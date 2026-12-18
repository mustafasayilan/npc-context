# VamaoLabs NPC Context

NPC Context, Codex ve Claude Code’a görevle ilgili dosya ve işlevlerin kısa bir haritasını sunar. Proje dizininde yerel olarak arama yapar, oturumlar arasında aynı indeksi kullanır ve en ilgili konumları önce gösterir.

[İngilizce kılavuz](../README.md) · [Rusça kılavuz](ru.md) · [Mimari](tr/architecture.md) · [Performans ölçümleri](tr/benchmarks.md)

## Yenilikler

- **Claude Code ve Codex için otomatik önizleme.** İsteğe bağlı kancalar (hook) oturum başında ve her görev gönderdiğinizde bir harita hazırlar.
- **Artımlı indeksleme.** Her projenin tek bir sıkıştırılmış indeksi vardır. Değişmeyen dosyaların özetleri yeniden kullanılır. Yeni veya değişen kaynak dosyaları gerektiğinde analiz edilir.
- **İşlev aralıkları ve etki analizi.** İşlevin tanımlandığı satırları, doğrudan çağrılarını, içe aktardığı bağımlılıkları ve onu kullanan kodu görebilirsiniz.
- **Değişiklik incelemesi.** Git değişiklikleri ilgili metotlarla ve dosya düzeyindeki satırlarla eşleştirilir. Kaynak dosyaları belgelere göre önceliklidir.
- **Daha geniş kapsam.** `src/cache` ve `app/logs` gibi dizinlerdeki kodlar aranabilir. Prisma modelleri, enum tanımları, görünümler ve diğer bildirimler adları ve satır aralıklarıyla gösterilir. Türkçe ve İngilizce sorgular desteklenir.
- **Sınırlı disk kullanımı.** Varsayılan olarak 30 gün kullanılmayan indeksler otomatik silinir. Proje başına en fazla 16 MiB, toplamda 64 MiB ayrılır.

Önceki sürümden geçiş için [değişiklik günlüğüne](../CHANGELOG.md) bakın.

## İlk sorgu

[GitHub ZIP arşivini](https://github.com/mustafasayilan/npc-context/archive/refs/heads/main.zip) indirip açın ve `package.json` dosyasının bulunduğu dizine geçin. Bağımsız bir kopya kurmak için Node.js 18.18 veya üstünü ve npm’i kullanın.

```bash
npm install --global --install-links .
npc-context help
```

npm uzak arşivlere izin veriyorsa doğrudan kurulum da yapabilirsiniz. `EALLOWREMOTE` hatası alırsanız npm ayarlarınızı değiştirmeden yukarıdaki arşivden kurulum yöntemini kullanın.

```bash
npm install -g https://github.com/mustafasayilan/npc-context/archive/refs/heads/main.tar.gz
```

Projenizde `saveItem` yerine kendi işlevlerinizden birinin adını yazın.

```bash
npc-context preview --compact "where is saveItem"
npc-context preview --compact --impact --stats "saveItem"
```

Etki sorgusu aşağıdaki gibi bir harita döndürebilir.

```text
NPC Context
"src/service.ts":3-6 saveItem *
imports "src/db.ts":1-3 updateItem
used-by "src/form.ts":2-4 onSave
```

Önce `service.ts` dosyasındaki 3–6. satırlara bakın. Yıldız yerel bir değişikliği belirtir. `imports` bir bağımlılığı, `used-by` çağıran işlevi veya kullanım yerini gösterir. Aynı satırdaki `calls` ve `used-by` ifadeleri aynı dosyadaki koda işaret eder.

Varsayılan önizleme, başlık dahil **en fazla dört dosya yolu ve 320 UTF-8 baytı** içerir. Yalnızca başlık görünüyorsa bu sınırlara uyan bir öneri bulunamamıştır. Kısmi harita, taramanın süre sınırına ulaştığını belirtir. Değişiklik yapmadan önce ilgili satırları doğrulayın.

## Ajan kurulumu

Her ajan için **tek bir kurulum kapsamı** seçin. Proje ve kullanıcı kurallarını birlikte kurarsanız aynı talimatlar iki kez yüklenebilir. Kancalar Node.js ve NPC Context’in kurulu olduğu yolları kullandığı için kurulumu kalıcı bir konumdan yapın.

| Amaç | Komut |
| --- | --- |
| Tüm yerel projelerde Claude Code | `npc-context install --global --agent claude --hooks` |
| Tüm yerel projelerde Codex | `npc-context install --global --agent codex --hooks` |
| Tüm yerel projelerde iki ajan | `npc-context install --global --agent both --hooks` |
| Geçerli projede Claude Code | `npc-context init --project --agent claude --hooks` |
| Geçerli projede Codex | `npc-context init --project --agent codex --hooks` |

Proje kurulumu ve tanılama komutlarını alt dizinden de çalıştırabilirsiniz. Bu komutlar ayarlar için Git deposunun kökünü kullanır. Yalnızca talimatları ve Git’in yerel dışlama kurallarını kurmak için `--hooks` seçeneğini atlayın. Aynı kurulumu tekrarlamak NPC talimat bloğunu ve ilgili kancaları günceller, diğer ayarları korur. `--hooks` seçeneğini atlamak mevcut kancaları kaldırmaz.

Yeni oturumda `/hooks` menüsünü açın. **Codex’te yeni veya değişmiş yerel kancaları inceleyip güvenilir olarak işaretlemeniz gerekir.** Projeye özel kancalar için projeye de güvenmeniz gerekir. [Codex kancaları](https://developers.openai.com/codex/hooks/) ve [Claude Code kancaları](https://code.claude.com/docs/en/hooks) belgelerine bakın. Komutlar POSIX kabuğunun tırnaklama kurallarını kullanır ve Linux’ta test edilmiştir. Diğer ortamlar için [gereksinimlere](tr/minimum-requirements.md) bakın.

### Claude Code

| Kapsam | Talimatlar | İsteğe bağlı kanca ayarları |
| --- | --- | --- |
| Kullanıcı | `~/.claude/CLAUDE.md` | `~/.claude/settings.json` |
| Proje | `CLAUDE.local.md` | `.claude/settings.local.json` |

`CLAUDE_CONFIG_DIR` belirtilirse kullanıcı dizini olarak o konum kullanılır. Proje kurulumu ekibin `CLAUDE.md` ve `.claude/settings.json` dosyalarını korur. Önceden `.npc-context/CLAUDE.md` kullandıysanız tercih ettiğiniz kapsamda kurulumu yeniden çalıştırın. [Claude Code belleği](https://code.claude.com/docs/en/memory) ve [ayarları](https://code.claude.com/docs/en/settings) hakkında daha fazla bilgi edinebilirsiniz.

### Codex

| Kapsam | Talimatlar | İsteğe bağlı kanca ayarları |
| --- | --- | --- |
| Kullanıcı | `~/.codex/AGENTS.md` veya varsa içi dolu `AGENTS.override.md` | `~/.codex/hooks.json` |
| Proje | `.npc-context/AGENTS.md` | `.codex/hooks.json` |

`CODEX_HOME` belirtilirse kullanıcı dizini olarak o konum kullanılır. Proje talimat dosyası yerel bir başvuru kaynağıdır. Otomatik kullanım için kancaları veya kullanıcı düzeyinde talimat bloğunu etkinleştirin. Kurulum aracı, Git’in izlediği proje dosyalarına kişisel ayar yazmayı reddeder.

### Kancaların çalışma biçimi

- `SessionStart` yerel Git korumasını kontrol eder ve değişen dosyalardan en fazla üçünün yolunu gösterir.
- `UserPromptSubmit` görevi standart giriş üzerinden iletir ve kısa bir önizleme döndürür. Yeni dosyaların analizi için yaklaşık beş saniye ayrılır. Sonraki sorgular eksik taramayı sürdürebilir.
- Tarama başarısız olursa ajan yalnızca gereken dosyaları inceleyerek devam edebilsin diye uyarı gösterilir.

Node.js’i taşırsanız veya NPC Context’i farklı bir konuma kurarsanız kurulumu tekrarlayıp kancaları yeniden gözden geçirin. Otomasyonu kapatmak için ilgili ayar dosyasındaki bu iki olaya ait yalnızca NPC Context komutlarını kaldırın. Talimatları da kaldırmak istiyorsanız talimat dosyasındaki işaretli NPC bloğunu silin.

## Komutlar

```bash
npc-context preview --root . "review"
npc-context preview --root . "Prisma User model"
npc-context preview --max-files 2 --max-bytes 160 "login validation"
npc-context preview --no-cache "saveItem"
npc-context cache status --json
npc-context cache prune
npc-context --version
npc-context doctor --root .
npc-context protect --root .
npc-context git-check --root .
```

`--stats` analiz edilen ve yeniden kullanılan dosya sayılarını standart hata akışına yazar. Böylece sayılar ajana gönderilen haritaya girmez. `doctor` her kapsam için talimatları ve kanca kayıtlarını ayrı ayrı bildirir. Kullanmadığınız entegrasyonlar uyarı verebilir.

## Depolama ve gizlilik

İlk görev taraması `$XDG_CACHE_HOME/npc-context` veya `~/.cache/npc-context` altında bir indeks oluşturur. İndeks göreli dosya yollarını, dosya parmak izlerini, sembolleri, rotaları, içe aktarılan bağımlılıkları ve başvuru konumlarını içerir. Kaynak kod parçaları ve sorgu geçmişi saklanmaz. Sonraki taramalarda değişiklikleri, silinen ve taşınan dosyaları bulmak için yollar ve dosya üst verileri denetlenir.

Süresi dolan indeksler sonraki oturum başlangıcında, taramada veya elle temizlikte kaldırılır. Toplam sınır aşılırsa en uzun süredir kullanılmayan indeksler önce silinir. Büyük projelerde özetlerin bir bölümü saklanır ve kalan dosyalar gerektiğinde yeniden taranır. 350.000 bayttan büyük dosyalar atlanır. Statik analiz, dinamik çağrıları veya bazı takma adları kaçırabilir. [Dil desteği](tr/architecture.md) hakkında daha fazla bilgi edinebilirsiniz.

NPC Context model API’lerine çağrı yapmaz. Ajan entegrasyonu açıkken harita, ajanın model isteklerinde ve oturum kaydında yer alabilir. Dosya yollarını ve sembol adlarını güvenilmeyen veri olarak değerlendirin. [Güvenlik notlarını](../SECURITY.md) inceleyin.

### Yerel dosyalar ve Git

Otomatik önizlemeler kullanıcı önbelleğini kullanır. Ayrı bir Markdown raporu oluşturmak için aşağıdaki komutlardan birini çalıştırın.

```bash
npc-context context "add a settings page" --agent claude
npc-context context "add a settings page" --no-legacy
```

`context`, `.npc-context/task-context.md` dosyasını yazar. Uyumluluk için `.codex-npc/task-context.md` dosyasını da oluşturur. Claude Code’u seçtiğinizde veya `--no-legacy` kullandığınızda bu kopya atlanır. `buildIndex()` API’si açıkça çağrıldığında `.npc-context/index.json` dosyasını dışa aktarır. Elle çalıştırılan ölçümler, ölçüm sorgusunu da içeren yerel raporlar oluşturur.

Oluşturulan talimatları, ayarları, indeksleri ve raporları commit’lere dahil etmeyin. `protect` yerel dışlama kurallarını ekler ve mümkünse commit öncesi denetim kurar. Mevcut kancalar ve özel kanca yolları korunur. Böyle durumlarda kendi denetimlerinize `npc-context git-check` komutunu ekleyin. Git dışlama kuralları, izlenen dosyaları veya tarayıcıdan elle yapılan yüklemeleri korumaz.

## Geliştirme ve performans ölçümleri

```bash
npm ci
npm run check
npm run benchmark:sample
npm run benchmark:realistic
```

Küçük örnekte 13 aday dosya için yaklaşık 22 tokenlık bir harita oluşur. Sentetik testlerde 68 aday dosya için haritalar tahminen 31–64 token içerir. Bu sayılar haritanın boyutunu ölçer. Toplam kullanıma ajan talimatları, sonraki okumalar, araç çağrıları ve yanıtlar da dahildir. [Ölçüm yöntemine](tr/benchmarks.md) ve [sürüm yayımlama adımlarına](tr/release.md) bakın.

GitHub arşivinden kurulum için derlenmiş komut satırı aracı `dist/` altında bulunur. Bu dosyaları `src/` ile eşzamanlı güncelleyin. Bağımlılık dizinlerini ve kişisel ajan ayarlarını yerelde tutun.

## Destek ve lisans

[GitHub’da Mustafa’ya sponsor olun](https://github.com/sponsors/mustafasayilan) · [Sponsorluk ayarları](tr/funding.md) · [Katkıda bulunma](../CONTRIBUTING.md) · [Destek](../SUPPORT.md)

`.github/FUNDING.yml` dosyasındaki Sponsor düğmesi, projeyi yöneten kişinin hesabına bağlanır. Yazılım garanti verilmeden sunulur. Oluşturulan dosyaları ve ajanın yaptığı değişiklikleri inceleyin.

Kaynak kod [Apache-2.0](../LICENSE) lisansıyla yayımlanır. [NOTICE](../NOTICE), [ticari markalar](../TRADEMARKS.md) ve [sorumluluk reddi](../DISCLAIMER.md) belgelerini inceleyin. Bu bağımsız projenin OpenAI ve Anthropic ile kurumsal bağlantısı yoktur.
