# Performans ölçümleri

NPC Context yerel bir ölçüm komutu içerir. Tarayıcıda değişiklik yaparken sonuçların beklendiği gibi olup olmadığını bu komutla kontrol ediyorum. Ölçümler, API faturanızda belirli bir tasarruf sağlayacağınızı garanti etmez.

```bash
npc-context benchmark --prompt "add a simple settings panel" --root .
```

Ölçümde iki tahmini token sayısı karşılaştırılır.

- **Kapsamlı taramanın tahmini token sayısı** ilk incelemede okunabilecek tüm aday metin ve kaynak kod dosyalarını kapsar.
- **NPC Context’in tahmini token sayısı** oluşturulan `.npc-context/task-context.md` dosyasının boyutuna dayanır.

Komut sonuçları şu dosyalara yazar.

```text
.npc-context/benchmark-results.json
.npc-context/benchmark-results.md
```

## Küçük örnek proje

Derlemeden sonra şu komutu çalıştırın.

```bash
npm run benchmark:sample
```

Depoyla birlikte gelen örnek projenin güncel sonucu aşağıda yer alıyor.

```text
Prompt: add a simple settings panel
Candidate files: 13
Selected files: 1
Baseline estimated tokens: 1,627
NPC Context estimated tokens: 22
Estimated savings: 98.6%
```

Örnek proje, sürekli entegrasyon (CI) sırasında ve yerel temel işlev testlerinde hızla çalışabilmesi için küçük tutuldu. Gerçek depolarda tasarruf, görevin ne kadar açık tanımlandığına, depo yapısına ve görevle ilgisiz kaynak kod miktarına bağlı olarak daha yüksek veya düşük olabilir.

## Gerçekçi sentetik test paketi

Test paketini şu komutla çalıştırın.

```bash
npm run benchmark:realistic
```

Güncel ölçümün özeti aşağıda yer alıyor.

```text
Repository shape: 16 domains, 68 candidate files, 5 prompts
Average estimated savings: 99.4%
```

Her isteğin sonucu tabloda ayrı ayrı gösteriliyor.

| İstek | Aday dosya | Seçilen dosya | Kapsamlı tarama (token) | NPC (token) | Tahmini tasarruf |
| --- | ---: | ---: | ---: | ---: | ---: |
| add a simple settings panel | 68 | 3 | 8,141 | 52 | 99.4% |
| fix invoice total rounding bug | 68 | 3 | 8,141 | 50 | 99.4% |
| add search result ranking by tag | 68 | 1 | 8,141 | 31 | 99.6% |
| update webhook retry handling | 68 | 1 | 8,141 | 33 | 99.6% |
| add permission audit export | 68 | 4 | 8,141 | 64 | 99.2% |

Test paketi her istek için beklenen özelliğe ait dizinin sonuçta yer aldığını denetler. Boş bir sonucun tasarrufu sıfır kabul edilir. Yüzdeler tam taramayla haritayı karşılaştırır. Ajanın daha sonra yaptığı işlemler hesaba katılmaz.

`scripts/benchmark-realistic.mjs` betiği bu test paketini yerel olarak oluşturur. Paket, farklı iş alanlarına ait servislerin, API yönlendirme dosyalarının, testlerin ve belgelerin bulunduğu bir TypeScript SaaS deposunu örnek alır. Bu sentetik projede sıralama algoritmasının elemesi gereken ilgisiz dosya sayısı küçük örnek projeye göre daha fazladır.

## Ölçümlerin sınırları

Bu değerler tahminidir. Kapsamlı bir yerel taramanın boyutuyla NPC Context çıktısının boyutunu karşılaştırır. Hizmet sağlayıcının faturalandıracağı tutara ilişkin bir garanti vermez.

Gerçek token kullanımını şu etkenler belirler.

- Kullanılan ajan
- Kullanılan model
- Sohbet geçmişi
- Sistem ve geliştirici talimatları
- Araç çıktıları
- Ajanın NPC Context çıktısından sonra okuduğu dosyalar
- Kullanıcının sonraki istekleri
