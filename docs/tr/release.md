# GitHub’da NPC Context’i güncelleme

Güncel `main` dalından kısa ömürlü bir dal oluşturun. Birleştirmeden önce kaynak kodu, testleri, belgeleri ve derlenmiş komut satırı aracını tek bir birleştirme isteğinde (pull request) birlikte inceleyin. Paketi npm’de yayımlamak ayrı bir işlemdir.

## Tarayıcıdan dosya yükleme

1. GitHub’ın dal seçicisini kullanarak `main` dalından yeni bir dal oluşturun.
2. Deponun kök dizininde **Add file → Upload files** seçeneğini açın. Değişen dosya ve dizinleri göreli yollarını koruyarak sayfaya sürükleyin. GitHub [tek seferde en fazla 100 dosya](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository) kabul eder. Daha büyük değişiklikleri aynı dala gruplar hâlinde yükleyin.
3. Yolların `src/`, `dist/` veya depodaki başka bir dizin yoluyla başladığını doğrulayın. Üst klasörü, ZIP arşivini, bağımlılık dizinini, yerel talimat dosyasını, kanca yapılandırmasını veya önbelleği yüklemeyin. Tarayıcıdan yapılan yüklemelerde yerel Git kancaları çalışmaz.
4. Yeni dosyaları yüklemek eski dosyaları kendiliğinden kaldırmaz. [Artık kullanılmayan dosyaları](https://docs.github.com/en/repositories/working-with-files/managing-files/deleting-files-in-a-repository) yalnızca önerilen değişiklik açıkça kaldırılmalarını gerektiriyorsa silin. Ekip talimatlarını ve depo ayarlarını koruyun.
5. `main` dalına birleştirme isteği açın. **Files changed** bölümünü inceleyin. Derlemenin ve testlerin başarıyla tamamlandığını doğruladıktan sonra değişiklikleri birleştirin.

## Doğrulama

Önerilen dalın bağımsız bir çalışma kopyasında veya geçici bir kopyasında aşağıdaki denetimleri çalıştırın.

```bash
npm ci
npm run check
npm run benchmark:sample
npm run benchmark:realistic
npm pack --dry-run
```

Yeni modüller, bildirim dosyaları ve kaynak eşleme dosyaları dahil olmak üzere `dist/` içeriğinin derleme çıktısıyla eşleştiğini doğrulayın. Paket dosyaları arasında yerel ayarlar veya otomatik oluşturulmuş raporlar olup olmadığını kontrol edin. İsteğe bağlı [CI şablonu](../github-actions-ci.yml) ancak `.github/workflows/` altına yerleştirildiğinde etkinleşir.

İngilizce, Türkçe ve Rusça kılavuzları birlikte güncelleyin. Test paketi örnekleri, ayarları, başlık düzeylerini, tablo düzenlerini ve bağlantıları karşılaştırır. Her çeviriyi anlam doğruluğu açısından ayrıca inceleyin.

## Sürüm yönetimi

Henüz yayımlanmayan değişiklikleri [değişiklik günlüğünün](../../CHANGELOG.md) `Unreleased` bölümünde tutun. Ayrı bir sürüm çıkaracaksanız sürüm numarasını seçin, paket bildirim dosyasını ve bağımlılık kilit dosyasını güncelleyin, paket içeriğini gözden geçirin ve birleştirilmiş commit’i etiketleyin. Paketi npm kayıt deposunda yalnızca proje sorumlusu sürüm yayımlamayı planlıyorsa ve paketin ad alanına erişim yetkisi varsa yayımlayın.
