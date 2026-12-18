# Mimari

NPC Context, Node.js üzerinde çalışan bir komut satırı aracıdır. Küçük ve deterministik bir çekirdeği vardır.

```text
CLI
  commands: init, install, context, preview, cache, benchmark, doctor, protect, git-check

Core
  discovery: rg first, then Git-aware and recursive fallbacks
  summarizer: declarations, line ranges, routes, imports, direct calls
  git: branch, remote, status, changed files, recent branches
  ranking: task terms + git diff + symbols + routes + manifests
  context writer: .npc-context/task-context.md
  benchmark: broad candidate estimate vs generated context estimate

Adapters
  Codex: user instructions and optional local hooks
  Claude Code: local or user instructions and optional hooks
  Project instructions: .npc-context/AGENTS.md and CLAUDE.local.md
```

## Bağlamın hazırlanması

1. Ajan veya kullanıcı `npc-context context "<task>" --root .` komutunu çalıştırır.
2. NPC Context, Git’in yerel `info/exclude` dosyasıyla kendi ürettiği çıktıları sürüm takibinin dışında tutar.
3. Taraması maliyetli dizinleri atlayarak aday dosyaları belirler.
4. Değişmeyen dosyaların özetlerini yeniden kullanır, yeni veya değişen dosyaları analiz eder.
5. Git durumunu ve dal bilgilerini okur.
6. Özetleri görevle ilgilerine göre sıralar.
7. `.npc-context/task-context.md` dosyasını yazar.
8. Ajan, depoda kapsamlı bir incelemeye başlamadan önce bu dosyayı okur.

`preview` oturum başında Git durumunu okur. Bir görev verildiğinde aday dosyaları belirlerken çalışma ağacının durumunu da paralel olarak okur. Açıkça belirtilen dosya yollarına ve adı verilen simgelere öncelik verir. Varsayılan çıktı en fazla dört yol ve 320 UTF-8 baytı içerir. Yer yetmezse önce simge bilgisi, ardından gerekirse dosya yolu çıkarılır. Belirsiz isteklerde yalnızca başlık dönebilir.

Codex ve Claude Code aynı komut kancasını kullanır. `SessionStart` Git korumasını denetler ve değişen dosyaların yollarını alır. `UserPromptSubmit` standart girdi üzerinden en fazla 8.192 karakter iletir. Kanca, haritayı `hookSpecificOutput.additionalContext` alanında döndürür. Önizleme başarısız olursa bir uyarı verir ve ajanın devam etmesine izin verir. Bu kancalar projedeki bağlam dosyalarını değiştirmez. Ajan haritayı kendi oturum kaydına ve modele gönderdiği isteklere dahil edebilir.

`preview --root` ile bir alt dizin belirtirseniz yalnızca o dizindeki değişiklikler gösterilir. Proje kurulumu ve `doctor`, ajan ayarları için Git deposunun kök dizinini kullanır. Otomatik önizleme, geçerli dizinin ait olduğu projeyi `--project-only` ile bulur.

Git’in genel dışlama kuralları yeni oluşturulan depoları da kapsar. Yerel `protect` kurulumu depoya özel dışlama kuralları ekler. Git’in varsayılan kanca dizini kullanılabiliyorsa commit öncesi denetimi de kurar. Bu denetim, commit için hazırlanan dosya yollarını ve NPC talimat bloklarını inceler. Komut satırı aracının kurulu olduğu yol değişirse koruma bir sonraki çalıştırmada NPC’nin commit öncesi betiğini günceller. Bunun için betiğin kullanıcı tarafından değiştirilmemiş olması gerekir. Özel betikler ve kanca yolları korunur.

## İndeksin yaşam döngüsü

Proje anahtarı, kök dizinin kanonik yolundan hesaplanan SHA-256 özetidir. Her dosyanın parmak izinde cihaz kimliği, inode numarası ve dosya boyutu yer alır. Ayrıca dosya içeriğinin ve durumunun en son ne zaman değiştiği nanosaniye hassasiyetinde kaydedilir. NPC Context, taşınan veya silinen dosyaları ve dışlama kurallarındaki değişiklikleri algılamak için her görevde dosya listesini yeniden çıkarır. Önbellek, dosya üst verilerini ve kodda gezinmeye yardımcı bilgileri içerir. Kaynak kod parçaları ve görev metni kaydedilmez.

Her değişiklikten sonra projenin gzip ile sıkıştırılmış tek indeks dosyası atomik olarak yenilenir. Mevcut indeks okunduğunda son kullanım zamanı güncellenir. İndeks eksikse, süresi dolmuşsa, okunamıyorsa veya bozulmuşsa yeniden tarama yapılır. Başlangıçta ve indeksleme sırasında 30 gündür kullanılmayan indeksler, bir saatten eski geçici dosyalar ve toplam boyutu 64 MiB sınırının üzerine çıkaran fazla indeksler silinir. Her indeks sıkıştırılmış hâlde en fazla 16 MiB, açıldığında en fazla 96 MiB olabilir. Proje bu sınırları aşarsa önbelleğe sığmayan dosyalar sonraki taramalarda yeniden analiz edilir. Temizliği istediğiniz zaman `npc-context cache prune` ile de başlatabilirsiniz.

Kanca, uzun süren ilk taramalarda komut zaman aşımına uğramadan ilerlemeyi kaydedebilmek için `--index-ms 5000` seçeneğini kullanır. Süre sınırı dosya grupları arasında kontrol edilir. Kısmi haritalar işaretlenir ve yalnızca doğrulanmış özetler kullanılır. Önizlemeyi doğrudan çalıştırdığınızda analiz için varsayılan bir süre sınırı yoktur. `--stats` seçeneği indeks sayaçlarını standart hata akışına yazar. Böylece sayaçlar model bağlamına girmez.

## Kodda gezinme

NPC Context, dosyaları belirlerken dizin adlarını proje içindeki konumlarına göre değerlendirir. `src`, `app`, `lib` veya `internal` gibi bir kaynak dizininin altındaki `cache`, `logs` veya `storage` dizinleri kod içerebilir. Bu alt dizinlerdeki JSON, XML ve YAML gibi veri dosyaları taramaya alınmaz. Tanınan kaynak dizinlerinin dışında kalan çalışma zamanı dizinleri, derleme çıktıları, `.cache`, `node_modules` ve otomatik üretilen kod da kapsam dışındadır. Oturum başlangıcında, görev önizlemelerinde ve elle bağlam oluştururken aynı dosya seçim kuralları uygulanır.

Prisma şema dosyalarında 350.000 baytlık dosya sınırı içinde dosya başına en fazla 512 adlandırılmış blok desteklenir. Ayrıştırıcı modelleri, enum tanımlarını, görünümleri, bileşik türleri, üreteçleri ve veri kaynaklarını tanır. Yorumları ve tırnak içindeki metni atlar. `Prisma User model` gibi bir sorguda eşleşen şema bildirimine öncelik verilir. Simge indeksine yalnızca adlar, türler ve satır aralıkları eklenir.

JavaScript ve TypeScript dosyalarındaki işlevlerin, metotların, ok işlevlerinin ve sınıfların satır aralıkları TypeScript ayrıştırıcısıyla belirlenir. Doğrudan çağrılar ve kullanım yerleri, yerel adların hangi bildirimlere bağlı olduğuna ve içe aktarılan simgelere yapılan başvurulara bakılarak saptanır. İndeks her betik için en fazla 128 bildirim, içe aktarılan simgelere 128 başvuru ve 128 yerel çağrı tutar. Sözdizimi hatası bulunan dosyalarda yalnızca başlangıç satırları gösterilebilir. Python’da girintilerden ve göreli içe aktarma bilgilerinden yararlanılır. Desteklenen diğer dillerde bildirimlerin başlangıç satırları mümkün olduğunca belirlenir. Hedefi çalışma anında belirlenen çağrılar, dolaylı çağrılar ve özel yol takma adları statik haritanın kapsamı dışındadır.

Git’in izlediği dosyalardaki değişiklikler, çevre satırları dahil edilmeden HEAD ile karşılaştırılır. Seçilen her dosyada değişen satırlarla kesişen en fazla iki bildirim belirlenir. Haritada metotlara, onları içeren sınıflardan önce yer verilir. `calls` ve satır içindeki `used-by` aynı dosyadaki kodu gösterir. Dosya yolunun başındaki `imports` doğrudan bağımlılığı, `used-by` ise seçilen kodu kullanan yeri gösterir. Dosya düzeyindeki bir kullanım için yalnızca satır numarası verilebilir. Belirli bir konumu ararken etki analizi istemediğiniz sürece ilişkili kod gösterilmez.

## Uyumluluk

Varsayılan olarak çıktılar `.npc-context/` dizinine yazılır.

Eski Codex iş akışlarıyla uyumluluk için bağlam komutu, `.codex-npc/task-context.md` dosyasına da yazar. Bu ek çıktıyı devre dışı bırakmak için `--no-legacy` veya `--agent claude` seçeneğini kullanın.
