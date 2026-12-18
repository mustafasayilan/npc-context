// Prisma blocks do not nest. Keep partial declarations, but never assign a
// closing brace across another declaration or an unexpected nested block.
export function prismaSymbols(lines) {
    const symbols = [];
    let pending;
    let open;
    let comment = false;
    let quoted = false;
    function code(raw) {
        let result = "";
        for (let i = 0; i < raw.length; i++) {
            const char = raw[i];
            if (comment) {
                if (char === "*" && raw[i + 1] === "/") {
                    comment = false;
                    i++;
                }
            }
            else if (quoted) {
                if (char === "\\")
                    i++;
                else if (char === '"')
                    quoted = false;
            }
            else if (char === '"') {
                quoted = true;
                result += '"';
            }
            else if (char === "/" && raw[i + 1] === "/") {
                break;
            }
            else if (char === "/" && raw[i + 1] === "*") {
                comment = true;
                result += " ";
                i++;
            }
            else {
                result += char;
            }
        }
        return result.trim();
    }
    for (let index = 0; index < lines.length; index++) {
        let line = code(lines[index]);
        if (!line)
            continue;
        const header = /^(model|enum|type|view|datasource|generator)\s+([A-Za-z_]\w{0,127})\s*(?=\{|$)/u.exec(line);
        if (header) {
            pending = { kind: header[1], name: header[2], line: index + 1 };
            line = line.slice(header[0].length);
            if (!line)
                continue;
        }
        if (pending && line.startsWith("{")) {
            if (symbols.length >= 512)
                break;
            open = pending;
            symbols.push(open);
            line = line.slice(1);
        }
        pending = undefined;
        if (!open)
            continue;
        const delimiter = line.match(/[{}]/u)?.[0];
        if (delimiter === "}")
            open.endLine = index + 1;
        if (delimiter)
            open = undefined;
    }
    return symbols;
}
//# sourceMappingURL=prisma.js.map