# oh-my-omp — Oh My Pi (`omp`) için Klasik Oh My OpenAgent (OmO) Disiplin Harness'ı

**`oh-my-omp`**, klasik OpenCode v1 eklenti döneminin rol ve iş akışı disiplinini (**Sisyphus, Prometheus, Atlas, Hephaestus** + **Metis, Momus, Oracle, Librarian, Explore, Sisyphus-Junior** + görev kategorileri), doğrudan **Oh My Pi (`@oh-my-pi/pi-coding-agent` / `omp`)** eklenti/uzantı mimarisi üzerine taşır.

Harici npm bağımlılığı yoktur, **air-gapped** ortamlarda çalışır ve OpenAI uyumlu **`vLLM` / `llama.cpp`** sunucularından `omp` tarafından otomatik keşfedilen modelleri doğrudan TUI üzerinden rollere atamanızı sağlar.

---

## Mimari Özeti

```text
Kullanıcı Komutu
 ├── /plan <konu>  ──▶ Prometheus (Salt-okunur, alt ajanlara <planning-context source="prometheus-read-only"> enjekte eder)
 │                        ├─ explore / librarian / metis (satır-içi ön boşluk ve risk analizi)
 │                        ├─ Mimari mülakat ("grill mode", yalnızca belirsiz kararlar varsa)
 │                        ├─ omo_boulder(init) ──▶ .sisyphus/plans/<slug>.md
 │                        └─ momus (satır-içi) ──▶ VERDICT otomatik .sisyphus/boulder.json'a işlenir
 │
 ├── /start-work   ──▶ Atlas (Boulder İcra Şefi)
 │                        ├─ Dalga/adım planı + .sisyphus/notepads/<slug>/ bilgisi
 │                        ├─ task({ context, tasks: [...] }) ile vLLM paralel dalga dağıtımı
 │                        ├─ Bağımsız doğrulama + omo_notepad(append)
 │                        ├─ omo_boulder(check, steps: [...], evidence) ──▶ toplu - [x] + .sisyphus/evidence/<slug>/step-<n>.txt
 │                        └─ agent_end otomatik devam & session.compacting bağlam koruması
 │
 └── /ulw <görev>  ──▶ Sisyphus + Ultrawork (Hızlı Otonom Mod)
                          └─ Paralel keşif + uzman/kategori işçileri + doğrulama
```

---

## Desteklenen Roller ve Kategoriler

### Ana Oturum Rolleri
| Rol | Komut | Görevi | Varsayılan `omp` Rol Mirası |
| :--- | :--- | :--- | :--- |
| **Sisyphus** | `/sisyphus`, `/ulw` | Ana orkestratör, niyet analizi, paralel alt ajan koordinasyonu | `@omo_sisyphus` → `@default` |
| **Prometheus** | `/plan`, `/prometheus` | Salt-okunur planlayıcı, mülakat, `.sisyphus/plans/` ve Momus denetimi | `@omo_prometheus` → `@plan` → `@slow` → `@default` |
| **Atlas** | `/start-work`, `/atlas` | Onaylı boulder planını dalga dalga uygular, doğrular ve kapatır | `@omo_atlas` → `@task` → `@default` |
| **Hephaestus** | `/hephaestus` | Derin otonom usta; karmaşık refaktör ve kök-neden çözümleri | `@omo_hephaestus` → `@slow` → `@task` → `@default` |

### Uzman Alt Ajanlar ve Kategoriler (`agents/*.md`)
- **Uzmanlar:** `metis`, `momus`, `oracle`, `librarian`, `explore`, `hephaestus`, `sisyphus-junior` (`spawns: []`)
- **Kategoriler:** `omo-quick`, `omo-deep`, `omo-visual-engineering`, `omo-writing`, `omo-unspecified-low`, `omo-unspecified-high`

---

## Kurulum (GitHub, Lokal Klasör, Tarball ve Script)

### 1. Doğrudan `omp plugin` ile (GitHub / Lokal Klasör / `.tgz`)
`omp` kurulu herhangi bir makinede doğrudan GitHub'dan veya lokal klasörden tek komutla kurabilirsiniz:
```bash
# Doğrudan GitHub reposundan:
omp plugin install github:tanercelikkiran/oh-my-omp

# Veya lokal klasörden geliştirme bağlantısı:
omp plugin link /path/to/oh-my-omp

# Air-gapped ortam için önceden paketlenmiş tarball:
npm pack
omp plugin install ./oh-my-omp-0.1.0.tgz
```

### 2. Python / `pip` ile (`pyproject.toml`)
```bash
# Doğrudan GitHub'dan veya lokalden:
pip install git+https://github.com/tanercelikkiran/oh-my-omp.git
# veya lokalden: pip install .

# Ardından omp eklentisi + 13 ajanı otomatik kur:
oh-my-omp install
# Pasif (standart omp) açılışla kurmak için:
oh-my-omp install --startup-role off
```

### 3. Script veya Node CLI ile (`~/.omp/agent/` veya Proje `.omp/`)
```powershell
# Node CLI ile:
node ./bin/oh-my-omp.mjs install
# veya Windows PowerShell:
.\scripts\install.ps1 -Scope Global
.\scripts\install.ps1 -Scope Project -TargetDir "C:\Projects\my-repo"
```
```bash
# Linux / macOS:
bash ./scripts/install.sh --scope global
```

---

## Açılış Modunu Değiştirme (`OmO:Sisyphus` Yerine Standart `omp` veya Başka Rol)

Varsayılan açılış rolü `sisyphus` olduğu için ilk açılışta `OmO:Sisyphus` görünür. Bunu istediğiniz zaman kalıcı olarak değiştirebilir veya pasif (`off`) yapabilirsiniz:

- **TUI içinden (en hızlı):**
  - `/omo` menüsünden **🚀 Açılış Rolünü Değiştir** seçeneğini kullanın, veya
  - `/omo startup off` (artık standart `omp` olarak açılır; `/plan`, `/ulw` veya `/sisyphus` yazınca OmO devreye girer),
  - Sadece o oturum için kapatmak isterseniz `/omo off` veya `/native`.
- **CLI'den (açmadan önce):**
  ```bash
  omp plugin config set oh-my-omp startupRole off
  # Geçerli değerler: off | sisyphus | prometheus | hephaestus | atlas
  ```
- **Ortam değişkeniyle (tek seferlik):**
  ```bash
  OMP_OMO_STARTUP_ROLE=off omp
  ```

---

## Sürüm Güncelleme & Bakım (Release Workflow)

Hem `package.json` hem Python (`pyproject.toml`, `oh_my_omp/__init__.py`) sürümlerini tek komutla eşitleyip yeniden derlemek için:
```bash
bun run version:bump patch   # veya minor / major / 0.2.0
git add -A
git commit -m "chore: release v0.1.1"
git tag v0.1.1
git push origin main v0.1.1
```
`v*` etiketi pushlandığında `.github/workflows/release.yml` otomatik olarak `.tgz` ve `.whl` paketlerini derleyip **GitHub Release** oluşturur.

---

## Model & Rol Seçimi (Ayrı Config Dosyası Olmadan!)

`oh-my-omp` ayrı bir `omo.yml` / `omo.json` modeli beklemez:
1. OpenAI uyumlu `vLLM` veya `llama.cpp` endpoint'iniz `omp` tarafından otomatik keşfedildikten sonra `omp` içinde **`/omo-models`** (veya `/models-omo`, `/omo`) komutunu çalıştırın.
2. Açılan menüde `ctx.modelRegistry.getAvailable("chat")` ile keşfedilen tüm modeller otomatik listelenir.
3. Herhangi bir rolü veya kategoriyi seçip:
   - Keşfedilen bir `provider/model` + thinking seviyesi (`auto`, `off`, `low`, `medium`, `high`, `xhigh`), ya da
   - `omp`'nin kendi `/model` slotlarını (`@default`, `@plan`, `@slow`, `@smol`, `@task`, `@designer`) atayabilirsiniz.
4. Seçimler doğrudan `omp`'nin kendi **`~/.omp/agent/config.yml`** (veya proje `.omp/config.yml`) dosyasındaki `modelRoles` ve `task.agentModelOverrides` alanlarına yazılır; diğer ayarlarınıza ve yorumlarınıza dokunulmaz.
5. Tek veya iki modeliniz varsa menüdeki **⚡ Hızlı Toplu Eşleştir** seçeneğiyle tek seferde tüm rolleri bağlayabilirsiniz.

---

## `vLLM` / `llama.cpp` KV-Cache (`appendOnlyContext`), Prefix Caching ve Paralel Fan-Out

- `oh-my-omp`, sistem prompt'unu her turda değiştiren saat/sayaç bilgileriyle bozmaz; bağlamı `before_agent_start` üzerinden `customType: "omo-harness-context"` mesajıyla enjekte eder.
- Üretim `vLLM` sunucularında yüksek eşzamanlılık için önerilen bayraklar:
  ```bash
  vllm serve <model> --enable-prefix-caching --enable-auto-tool-choice --tool-call-parser <parser>
  ```
- **Paralel Dalga & Ortak Önek (`task({ context, tasks: [...] })`):** Atlas ve Sisyphus aynı dalgadaki çakışmayan dosyaları tek bir batch `task` çağrısında göndererek `vLLM` continuous batching ve Automatic Prefix Caching (APC) mekanizmasından doğrudan yararlanır; tamamlanan dalga `omo_boulder({ action: "check", steps: [...], evidence: "..." })` ile tek seferde kapatılır.
- `~/.omp/agent/config.yml` dosyanızda `omp`'nin prefix cache korumasının açık olduğundan emin olun:
  ```yaml
  provider:
    appendOnlyContext: on
  ```
- `omp` native hafıza araçları (`memory`, `retain`, `recall`) aktifse Atlas ve Sisyphus kalıcı mimari kararları yerel hafızaya, görev adımlarını ise `.sisyphus/plans/` + `.sisyphus/notepads/` altına yazar.

---

## Araçlar ve Koruma Katmanları (Hooks)

- **Özel Araçlar (`loadMode: "essential"`, `strict: false`):** `omo_boulder` (`step` ve çoklu `steps[]` toplu dalga onayı destekli), `omo_notepad`, `omo_status`
- **Prometheus Salt-Okunur Koruması & Enjeksiyonu:** Planlama modundayken `bash`, `edit`, `patch`, `hashline_edit`, `.sisyphus/` dışı `write` ve mutasyon yapan alt ajanların (`sisyphus-junior`, `hephaestus`, `omo-*` veya `quick`/`deep` kısaltmaları) başlatılmasını engeller; izin verilen salt-okunur alt ajanlara (`metis`, `momus`, `explore`, `librarian`, `oracle`) otomatik `<planning-context source="prometheus-read-only">` enjekte eder.
- **Satır-İçi `metis` / `momus` ve Otomatik Verdict & Kanıt Kaydı:** `metis` ve `momus` `blocking: true` ile satır içi çalışır; Momus `VERDICT` kararı otomatik olarak `.sisyphus/boulder.json` dosyasına kaydedilir, `omo_boulder(check)` adım kanıtlarını `.sisyphus/evidence/<slug>/step-<n>.txt` altına yazar.
- **`session.compacting` Hafıza Koruması & Açılış Bildirimi (`session_start`):** Bağlam sıkıştırması sırasında aktif OmO rolü, boulder ilerlemesi (`X/Y`), guardrails, sıradaki adımlar ve notepad özetini özete sabitler; yarım kalmış (`in_progress`) boulder varsa açılışta `/start-work` hatırlatması gösterir.
- **Kategori Kısaltma Düzeltme & Retry Rehberi:** `category: "quick"` veya `agent: "quick"` gibi kısaltmaları otomatik `omo-quick` vb. ajanlara çevirir; hatalı `task` çağrılarında `[TASK CALL FAILED — IMMEDIATE RETRY GUIDE]` ipucu döner.
- **Notepad Append-Only Koruması:** `.sisyphus/notepads/` altındaki dosyalara ham `write`/`edit` yapılmasını engelleyip `omo_notepad` kullanmaya zorlar.
- **Loop Babysitter:** Arka arkaya 3 kez aynı başarısız araç çağrısında uyarı verir, 4. tekrarda çağrıyı durdurup kök-neden analizi (`oracle`) ister.
- **Otomatik Devam & Tıkanma Freni (`agent_end`):** Atlas veya Ultrawork modunda kalan `- [ ]` adımı varsa otomatik devam eder; 3 tur boyunca hiç adım ilerlemezse GPU döngüsünü durdurup kullanıcıyı uyarır.

---

## Doğrulama

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\verify.ps1"
```
