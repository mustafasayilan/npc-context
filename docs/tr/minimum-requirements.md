# Asgari gereksinimler

## Komut satırı

- [Ana kılavuzdaki](../tr.md) kurulum örnekleri için Node.js 18.18 veya daha yeni bir sürüm ve npm gerekir.
- Projeye okuma erişimi gerekir. `preview` komutu, ajan yapılandırması olmadan da çalışır. Paylaşılan indeksi kullanmamak için `--no-cache` seçeneğini ekleyin.
- Proje çıktıları, yerel Git koruması veya kullanıcı düzeyinde ajan ayarları için ilgili dizinlere yazma erişimi gerekir.

npm `EALLOWREMOTE` hatası verirse [uzak arşiv ilkesi](https://docs.npmjs.com/cli/v11/using-npm/config/#allow-remote) URL üzerinden kurulumu kısıtlıyor demektir. Deponun ZIP arşivini indirip açın. `package.json` dosyasının bulunduğu dizine geçip `npm install --global --install-links .` komutunu çalıştırın. [install-links seçeneği](https://docs.npmjs.com/cli/v11/commands/npm-install/#install-links) paketin bir kopyasını bağımlılıklarıyla birlikte kurar.

Git, değişikliklerin algılanmasını ve commit denetimlerini sağlar. Dosyaları daha hızlı bulmak için ripgrep (`rg`) kurun. ripgrep kullanılamıyorsa NPC Context önce Git’i dener, o da kullanılamıyorsa dizinleri tek tek tarar. Dizin taraması depodaki tüm dışlama kurallarını yorumlayamaz.

Yerel indeksleme için GPU, Python, model API’sine erişim bilgileri veya internet bağlantısı gerekmez. Bağımlılıkları kurmanın ve bir yapay zekâ ajanı çalıştırmanın ayrı gereksinimleri vardır.

## Otomatik ajan entegrasyonu

`--hooks` seçeneğini kullanmadan önce komut satırı aracını kalıcı bir konuma kurun. Ajanın Node.js’e, kurulu araca ve projeye erişebilmesi gerekir. Codex veya Claude Code’un `SessionStart` ve `UserPromptSubmit` komut kancalarını destekleyen bir sürümünü kullanın.

Kanca komutları POSIX uyumlu bir kabuk gerektirir ve Linux’ta test edilmiştir. Aynı komutun iki kez çalışmasını önlemek için her ajanı tek bir kapsamda kurun. Tüm projeler için genel kurulumu veya yalnızca geçerli projeye özel kurulumu seçebilirsiniz. Yeni bir oturum açıp `/hooks` ile yapılandırmayı inceleyin. Kancalar kullanılamıyorsa proje dizininde `npc-context preview` komutunu çalıştırın.

## Kaynak kullanımı

İlk tarama, seçim ölçütlerine uyan dosyaları okur. JavaScript ve TypeScript dosyalarının analizi için TypeScript gerektiğinde yüklenir. Sonraki taramalarda dosya yolları ve üst veriler yine kontrol edilir. Bellek kullanımı ve çalışma süresi dosyaların sayısına ve karmaşıklığına göre değişir. Tarayıcı 350.000 bayttan büyük dosyaları atlar.

Ortam değişkeni mutlak bir dizin yolu belirtiyorsa indeks `$XDG_CACHE_HOME/npc-context` altında, aksi hâlde `~/.cache/npc-context` altında saklanır. Sıkıştırılmış indekslerin boyutu proje başına 16 MiB ve toplamda 64 MiB ile sınırlıdır. Sınırı aşan projelerde bazı dosyaların sonraki taramalarda yeniden analiz edilmesi gerekebilir. Temizlik sırasında 30 gündür kullanılmayan indeksler silinir. Gerçek disk kullanımını `npc-context cache status` ile kontrol edin.

Elle çalıştırılan `context` ve `benchmark` komutları proje içine ayrı dosyalar yazar. Bu çıktılar paylaşılan indeksin boyut sınırına dahil edilmez. İndeks temizliği ve desteklenen diller için [mimari notlarına](architecture.md) bakın.
