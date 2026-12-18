# VamaoLabs NPC Context

NPC Context, Codex ve Claude Code için ilgili dosyaları, işlevlerin satır aralıklarını ve doğrudan bağımlılıkları yerel olarak bulur. İlk taramada proje indeksi oluşturur. Sonraki sorgularda değişmeyen dosyaların özetlerini yeniden kullanır.

## Kurulum ve ilk sorgu

Node.js 18.18 veya üstü gerekir. GitHub’daki `main` sürümünü yüklemek için aşağıdaki komutu çalıştırın.

```bash
npm install -g https://github.com/mustafasayilan/npc-context/archive/refs/heads/main.tar.gz
```

Proje dizininde otomatik entegrasyonu açmadan da sorgu çalıştırabilirsiniz. `saveItem` yerine kendi projenizdeki bir işlevin adını yazın.

```bash
npc-context preview "saveItem nerede?"
npc-context preview --impact --stats "saveItem"
npc-context preview "değişiklikleri incele"
```

`--impact` doğrudan bağımlılıkları ve çağıran kodu gösterir. `--stats` yeniden kullanılan ve analiz edilen dosya sayılarını standart hata akışına yazar. `*` yerel değişiklikleri belirtir.

## Codex ve Claude Code

Her ajan için kullanıcı düzeyinde veya proje düzeyinde tek bir kurulum seçin. Otomatik komutlar POSIX uyumlu bir kabuk gerektirir ve Linux’ta test edilmiştir.

İki araç için de tüm yerel projelerde otomatik kullanımı tek komutla açabilirsiniz.

```bash
npc-context install --global --agent both --hooks
```

Tek bir araç için `both` yerine `codex` veya `claude` yazın. Claude Code’u yalnızca geçerli projede yapılandırmak için proje kökünde şu komutu kullanın.

```bash
npc-context init --project --agent claude --hooks
```

`--hooks` seçeneğiyle `SessionStart` oturum başında değişen dosyaları, `UserPromptSubmit` ise her istekte göreve uygun kısa bir listeyi hazırlar. Bu seçeneği atlarsanız kurulum ajan talimatlarını yazar ve otomatik çağrıları eklemez. Yeni bir oturum açıp `/hooks` üzerinden ayarları kontrol edin.

Claude Code, kullanıcı talimatlarını `~/.claude/CLAUDE.md` dosyasından, ayarları ise `~/.claude/settings.json` dosyasından okur. `CLAUDE_CONFIG_DIR` tanımlıysa bu dizin kullanılır. Projeye özel kurulumda `CLAUDE.local.md` ve `.claude/settings.local.json` kullanılır. NPC Context çıktılarını, talimatlarını ve yerel ayarlarını Git’e eklemeyin. Commit öncesinde `npc-context git-check` çalıştırın.

## Önbellek ve sınırlar

```bash
npc-context cache status
npc-context cache prune
```

Sıkıştırılmış indeksler proje başına 16 MiB, toplamda 64 MiB ile sınırlıdır. 30 gündür kullanılmayan indeksler bir sonraki temizlikte silinir. İndeks sorgu geçmişini veya kaynak kod parçalarını saklamaz. Önbelleği kullanmadan taramak için `preview --no-cache` seçeneğini ekleyin.

Önizleme varsayılan olarak en fazla dört dosyayı listeler ve UTF-8 biçiminde 320 baytı aşmaz. 350.000 bayttan büyük dosyalar taramaya alınmaz. Dinamik çağrılar eksik kalabilir. Değişiklik yapmadan önce önerilen satırları doğrulayın. Toplam token tüketimi ajanın sonraki okumalarına ve yanıtına da bağlıdır.

[Ayrıntılı kullanım](../README.md) · [Sistem gereksinimleri](minimum-requirements.md) · [Ölçüm yöntemi](benchmarks.md)

[Projeyi destekleyin](funding.md) · [Sorumluluk reddi](../DISCLAIMER.md)
