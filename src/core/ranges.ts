import ts from "typescript";
import type { ImportReference, LocalCall, SymbolHint } from "./types.js";

type Binding = Pick<ImportReference, "source" | "name">;

// Bind names within this one input. Never resolve modules or load project configs.
function localProgram(file: ts.SourceFile): ts.Program {
  const options: ts.CompilerOptions = { noLib: true, noResolve: true, allowJs: true, types: [] };
  const host: ts.CompilerHost = {
    getSourceFile: (path) => path === file.fileName ? file : undefined,
    getDefaultLibFileName: () => "",
    getCurrentDirectory: () => "",
    getCanonicalFileName: (path) => path,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    fileExists: () => false,
    readFile: () => undefined,
    writeFile: () => {}
  };
  return ts.createProgram([file.fileName], options, host);
}

function importedModule(node: ts.CallExpression): string | undefined {
  const callee = node.expression;
  if (callee.kind !== ts.SyntaxKind.ImportKeyword && !(ts.isIdentifier(callee) && callee.text === "require")) return;
  const arg = node.arguments[0];
  return arg && ts.isStringLiteralLike(arg) ? arg.text : undefined;
}

function propertyUsed(node: ts.Node): string | undefined {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.expression === node) return parent.name.text;
  if (ts.isElementAccessExpression(parent) && parent.expression === node && ts.isStringLiteralLike(parent.argumentExpression)) {
    return parent.argumentExpression.text;
  }
  return undefined;
}

function symbolFor(node: ts.Node): { name: string; kind: string } | undefined {
  if (ts.isExportAssignment(node) && (ts.isArrowFunction(node.expression) || ts.isFunctionExpression(node.expression))) {
    return { name: "default", kind: "function" };
  }
  if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) {
    return { name: node.name?.text ?? "default", kind: ts.isFunctionDeclaration(node) ? "function" : "type" };
  }
  if (ts.isInterfaceDeclaration(node) || ts.isEnumDeclaration(node) || ts.isTypeAliasDeclaration(node)) {
    return { name: node.name.text, kind: "type" };
  }
  if (ts.isConstructorDeclaration(node)) return { name: "constructor", kind: "member" };
  if (ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) {
    if (!ts.isComputedPropertyName(node.name)) return { name: node.name.text, kind: "function" };
  }
  if (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node) || ts.isPropertyAssignment(node)) {
    if (!ts.isIdentifier(node.name)) return;
    const value = node.initializer;
    if (value && (ts.isArrowFunction(value) || ts.isFunctionExpression(value))) {
      return { name: node.name.text, kind: "function" };
    }
    if (ts.isVariableDeclaration(node)) return { name: node.name.text, kind: "variable" };
  }
  if (ts.isFunctionExpression(node) && node.name) return { name: node.name.text, kind: "function" };
  return undefined;
}

export function scriptDetails(relativePath: string, text: string) {
  const file = ts.createSourceFile(relativePath, text, ts.ScriptTarget.Latest, true);
  // Compiler recovery can synthesize a missing closing delimiter. In that case
  // retain line hints only, even when the recovered node has a plausible span.
  const parsed = file as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] };
  const complete = (parsed.parseDiagnostics ?? localProgram(file).getSyntacticDiagnostics(file)).length === 0;
  const declarations: SymbolHint[] = [];
  const variables: SymbolHint[] = [];
  const imports = new Set<string>();
  const references: ImportReference[] = [];
  const seen = new Set<string>();
  const bindings = new Map<ts.Node, Binding>();
  const locals = new Map<string, Binding>();
  const ambiguous = new Set<string>();
  const uses: { node: ts.Identifier; owner?: string }[] = [];
  const calls: { node: ts.Identifier; owner?: string }[] = [];
  const functions = new Map<string, ts.Node>();
  const targetLines = new Map<ts.Node, number>();
  const declared = new Set<string>();
  const reassigned = new Set<string>();
  const defaults = new Set<string>();
  let checker: ts.TypeChecker | undefined;

  function lineAt(offset: number): number {
    return file.getLineAndCharacterOfPosition(offset).line + 1;
  }

  function reference(source: string, name: string, node: ts.Node, owner?: string): void {
    if (references.length >= 128 || source.length > 512 || name.length > 128) return;
    const key = [source, name, owner].join("\0");
    if (seen.has(key)) return;
    seen.add(key);
    references.push({ source, name, line: lineAt(node.getStart(file)), ...(owner && { owner }) });
  }

  function bind(node: ts.Node, local: string, source: string, name: string): void {
    if (locals.has(local) || ts.isVariableDeclaration(node) || ts.isBindingElement(node)) ambiguous.add(local);
    const binding = { source, name };
    locals.set(local, binding);
    bindings.set(node, binding);
  }

  // Collect static bindings before inspecting function bodies, including hoisted uses.
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteralLike(statement.moduleSpecifier)) {
      const source = statement.moduleSpecifier.text;
      imports.add(source);
      const clause = statement.importClause;
      if (clause?.name) bind(clause, clause.name.text, source, "default");
      const named = clause?.namedBindings;
      if (named && ts.isNamespaceImport(named)) bind(named, named.name.text, source, "*");
      if (named && ts.isNamedImports(named)) {
        for (const item of named.elements) bind(item, item.name.text, source, (item.propertyName ?? item.name).text);
      }
    } else if (ts.isImportEqualsDeclaration(statement) && ts.isExternalModuleReference(statement.moduleReference)) {
      const source = statement.moduleReference.expression;
      if (ts.isStringLiteralLike(source)) {
        imports.add(source.text);
        bind(statement, statement.name.text, source.text, "*");
      }
    } else if (ts.isExportDeclaration(statement)) {
      const source = statement.moduleSpecifier;
      const clause = statement.exportClause;
      if (source && ts.isStringLiteralLike(source)) {
        imports.add(source.text);
        if (!clause || ts.isNamespaceExport(clause)) {
          reference(source.text, "*", statement, clause?.name.text);
        } else {
          for (const item of clause.elements) {
            reference(source.text, (item.propertyName ?? item.name).text, item, item.name.text);
          }
        }
      } else if (clause && ts.isNamedExports(clause)) {
        for (const item of clause.elements) {
          if (item.name.text === "default" && item.propertyName) defaults.add(item.propertyName.text);
        }
      }
    } else if (ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression)) {
      defaults.add(statement.expression.text);
    }
  }

  function recordLoad(node: ts.CallExpression, owner?: string): void {
    const source = importedModule(node);
    if (!source) return;
    imports.add(source);
    let expression: ts.Node = node;
    while (ts.isAwaitExpression(expression.parent) || ts.isParenthesizedExpression(expression.parent)) {
      expression = expression.parent;
    }
    const member = propertyUsed(expression);
    const parent = member ? expression.parent.parent : expression.parent;
    if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
      bind(parent, parent.name.text, source, member ?? "*");
    } else if (ts.isVariableDeclaration(parent) && ts.isObjectBindingPattern(parent.name)) {
      for (const element of parent.name.elements) {
        if (!ts.isIdentifier(element.name) || (element.propertyName && !ts.isIdentifier(element.propertyName))) continue;
        bind(element, element.name.text, source, element.propertyName?.text ?? element.name.text);
      }
    } else {
      reference(source, member ?? "*", node, owner);
    }
  }

  function visit(node: ts.Node, owner?: string): void {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isExportDeclaration(node) && node.moduleSpecifier) return;
    const symbol = symbolFor(node);
    if (symbol && symbol.name.length <= 128 && /^#?[\p{L}_$][\p{L}\p{N}_$]*$/u.test(symbol.name)) {
      const target = symbol.kind === "variable" ? variables : declarations;
      if (target.length < 128) {
        const start = node.getStart(file);
        const line = lineAt(start);
        const endLine = complete && node.end > start ? lineAt(node.end - 1) : undefined;
        const statement = ts.isVariableDeclaration(node) ? node.parent.parent : node;
        const isDefault = statement.parent === file && (ts.isExportAssignment(statement) || defaults.has(symbol.name)
          || (ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)));
        target.push({ ...symbol, line, ...(endLine && { endLine }), ...(isDefault && { isDefault: true }) });
        if (complete && symbol.kind === "function" && (
          (ts.isFunctionDeclaration(node) && node.name && node.body) ||
          (ts.isVariableDeclaration(node) && (node.parent.flags & ts.NodeFlags.Const))
        )) {
          functions.set(symbol.name, node);
          targetLines.set(node, line);
          if (statement.parent !== file) ambiguous.add(symbol.name);
        }
      }
      if (symbol.kind !== "variable") owner = symbol.name;
    }
    if (ts.isCallExpression(node)) {
      recordLoad(node, owner);
      if (complete && ts.isIdentifier(node.expression)) calls.push({ node: node.expression, owner });
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(node.left)) {
      reassigned.add(node.left.text);
    }
    if (ts.isIdentifier(node) && "name" in node.parent && node.parent.name === node && !ts.isPropertyAccessExpression(node.parent)) {
      if (declared.has(node.text)) ambiguous.add(node.text);
      declared.add(node.text);
    }
    if (ts.isIdentifier(node) && locals.has(node.text) && !bindings.has(node.parent)) {
      const parent = node.parent;
      if (ts.isPropertyAccessExpression(parent) && parent.name === node) return;
      if (ts.isQualifiedName(parent) && parent.right === node) return;
      if ("name" in parent && parent.name === node) ambiguous.add(node.text);
      uses.push({ node, owner });
    }
    ts.forEachChild(node, (child) => visit(child, owner));
  }
  visit(file);

  // Ordinary imported calls only need the alias table. Resolve shadowed names
  // and CommonJS/local bindings with the checker after seeing the whole scope.
  for (const { node, owner } of uses) {
    if (references.length >= 128) break;
    const parent = node.parent;
    let binding = locals.get(node.text);
    if (ambiguous.has(node.text) || ts.isExportSpecifier(parent)) {
      checker ??= localProgram(file).getTypeChecker();
      let target;
      if (ts.isShorthandPropertyAssignment(parent)) target = checker.getShorthandAssignmentValueSymbol(parent);
      else if (ts.isExportSpecifier(parent)) target = checker.getExportSpecifierLocalTargetSymbol(parent);
      else target = checker.getSymbolAtLocation(node);
      const declaration = target?.declarations?.[0];
      binding = declaration && bindings.get(declaration);
    }
    if (binding) {
      const name = binding.name === "*" ? propertyUsed(node) ?? "*" : binding.name;
      reference(binding.source, name, node, ts.isExportSpecifier(parent) ? parent.name.text : owner);
    }
  }
  // Resolve after visiting the whole file so hoisted functions and shadowing
  // are visible. Unique top-level names need no type checker.
  const localCalls: LocalCall[] = [];
  for (const { node, owner } of calls) {
    if (localCalls.length >= 128) break;
    const name = node.text;
    let target = functions.get(name);
    if (!target || locals.has(name) || reassigned.has(name)) continue;
    if (ambiguous.has(name)) {
      checker ??= localProgram(file).getTypeChecker();
      const matches = checker.getSymbolAtLocation(node)?.declarations;
      if (matches?.length !== 1) continue;
      target = matches[0];
    }
    const targetLine = targetLines.get(target);
    if (targetLine) localCalls.push({ name, line: lineAt(node.getStart(file)), ...(owner && { owner }), targetLine });
  }
  return {
    symbols: [...declarations, ...variables].slice(0, 128),
    imports: [...imports].filter((source) => source.length <= 512).slice(0, 128),
    references,
    localCalls
  };
}
