# ChartLens — Análise técnica visual educacional (RN + módulos nativos)

> Este arquivo é a fonte de verdade para qualquer sessão de desenvolvimento (humana ou do Claude).
> Leia inteiro antes de escrever código. Atualize o status dos marcos ao concluir cada um.

## 1. Propósito e limites inegociáveis

- Ferramenta **educacional** de análise técnica visual para gráficos de curto prazo.
- **Não** executa ordens, **não** clica, **não** automatiza nenhuma corretora, **não** injeta toques, **não** usa AccessibilityService para interagir com apps de terceiros.
- **Não garante lucro.** O aviso de risco (`RISK_DISCLAIMER_PT`, `src/contracts/signal.ts`) aparece: no onboarding (aceite obrigatório, grava `riskAcknowledgedAtMs`), no rodapé do Dashboard, em toda notificação de sinal e em cada item do Histórico.
- Processamento **100% local**. Nenhum frame, print ou sinal sai do dispositivo. Sem analytics, sem rede.
- A captura só começa após consentimento explícito do usuário (diálogo do sistema) e é sempre visível (notificação persistente no Android; indicador de gravação no iOS).
- ROI obrigatória: o app só analisa o recorte do gráfico; nunca persiste a tela inteira.

## 2. Regras de trabalho (para o Claude)

1. Construção incremental por marcos testáveis. Nunca gerar o app inteiro de uma vez.
2. Proibido placeholder, `// TODO`, `// implementar aqui`, função vazia ou mock disfarçado. Se algo não for implementado no marco, ele **não** aparece no código.
3. Todo código entregue deve compilar e ter um critério de teste explícito (comando ou passo manual).
4. Toda lógica de indicador tem teste unitário com vetores conhecidos (`__tests__/core`).
5. Contratos em `src/contracts` são a única definição de tipos compartilhados. Mudança de contrato = incrementar `schemaVersion` e registrar aqui.
6. Limitações de plataforma (seção 3) devem ser exibidas ao usuário na UI quando relevantes (ex.: tela preta = conteúdo protegido).

## 3. Limitações reais por sistema operacional

### Android (Kotlin, MediaProjection)
- O consentimento (`createScreenCaptureIntent`) é pedido a cada sessão. A partir do Android 14 o token não pode ser reutilizado e o usuário pode escolher compartilhar **um app** ou a tela inteira.
- O `Foreground Service` com tipo `mediaProjection` deve ser iniciado **depois** do consentimento e exige notificação persistente. Sem ela o sistema derruba o serviço.
- Apps com `FLAG_SECURE` (muitas corretoras e bancos) entregam frame **preto**. O app não contorna isso; deve detectar (`blackFrameSuspected`) e avisar.
- Fabricantes (Xiaomi, Samsung, etc.) podem matar o serviço por economia de bateria; orientar o usuário a desativar a otimização.
- FPS efetivo de 1–3 fps; o processamento descarta frames em vez de enfileirar (back-pressure).

### iOS / iPadOS (Swift, ReplayKit)
- A transmissão **só começa por ação manual do usuário** (`RPSystemBroadcastPickerView`). O app não pode iniciá-la sozinho.
- A **Broadcast Upload Extension** tem limite rígido de ~50 MB de RAM; acima disso o sistema a encerra. Todo buffer deve ser reduzido (recorte + downscale) antes de qualquer cópia.
- O app principal é **suspenso** em segundo plano. Logo, quem analisa em tempo real com o app fora da tela é a **extensão**. Consequência arquitetural (decidida): o motor de indicadores roda dentro da extensão, em Swift (ver D1 e seção 10).
- Conteúdo protegido (DRM) chega em branco. Extensão e app trocam dados via App Group (`group.<bundle>.chartlens`) e Darwin notifications.
- iPad: mesmo mecanismo; layout responsivo e Split View exigem recalcular a ROI (a ROI é normalizada 0..1 justamente para isso).

### Distribuição (risco de produto)
- A política do Google Play proíbe apps que ofereçam negociação de opções binárias; a política de anúncios do Google também trata sinais/software para opções binárias como proibidos. A Apple proíbe apps que facilitam negociação de opções binárias. Este app não negocia, mas o enquadramento "sinais para opções binárias" pode ser rejeitado. Antes de publicar, ler as políticas vigentes e considerar posicionamento neutro (análise técnica de gráficos), distribuição por APK/TestFlight e consulta jurídica local. Referência: https://support.google.com/googleplay/android-developer/answer/9876821

## 4. Decisões de arquitetura

- **D0 – Módulo nativo:** Expo Modules API (`modules/screen-capture`), construído sobre JSI, com eventos tipados (`NativeCaptureEvents`). Atende ao requisito de ponte nativa sem `NativeEventEmitter` legado. O frame **não** atravessa a bridge: só o `fileUri` do JPEG já recortado.
- **D1 – Onde roda o motor (DECIDIDO pelo dono do projeto, Marco 4):**
  - Android: motor TypeScript no JS (o serviço em primeiro plano mantém o processo vivo).
  - iOS/iPadOS: o motor leve de indicadores/confluência é **portado para Swift e roda dentro da Broadcast Upload Extension** (App Group), porque o app principal é suspenso em segundo plano. Regras obrigatórias: (1) limite estrito de memória (orçamento da seção 10: degrada a 30 MB, descarta frames a 38 MB, encerra a 44 MB); (2) **sem OCR pesado na extensão**: nada de Vision/`VNRecognizeTextRequest`/Core ML lá dentro; a extensão faz só trabalho barato de pixels (recorte, varredura de colunas de candle, cálculo de indicadores); (3) o OCR de par/timeframe/preço roda no app principal (em primeiro plano) ou vira configuração manual lida da extensão pelo App Group; (4) paridade TS ↔ Swift ↔ Kotlin garantida por vetores de teste compartilhados (`__tests__/fixtures/golden`), gerados pelo motor TS e consumidos pelos testes Swift. A porta em si entra no Marco 5 junto com a leitura de candles, que é o que alimenta o motor; o Marco 4 entrega a infraestrutura onde ele vai morar.
- **D2 – Visão:** recorte e leitura de pixels no nativo (desempenho). OCR com ML Kit Text Recognition (Android) e Vision `VNRecognizeTextRequest` (iOS). Candles por varredura de colunas (cor verde/vermelha, corpo e pavios). Escala de preço por dois rótulos do eixo lidos por OCR; sem escala confiável, `priceUnit = 'NORMALIZED'`.
- **D3 – Estado/Storage (atualizado no Marco 2):** Zustand; configurações em `expo-sqlite/kv-store` (leitura síncrona na inicialização, sempre validadas por `sanitizeSettings`); histórico em SQLite (`expo-sqlite`). MMKV foi descartado para não depender de módulos nativos extras. Prints do histórico entram no Marco 5.
- **D4 – Notificações (atualizado no Marco 2):** `expo-notifications` (mantido pela Expo, atende ao requisito "Notifee / Expo Notifications"). Som customizado via `sounds` do config plugin (exige novo build do dev client ao trocar os arquivos). No Android som/vibração pertencem ao canal e são imutáveis: o id do canal codifica essas escolhas (`channelIdFor`) e canais `signals_*` antigos são apagados. Cooldown em dois níveis (global e mesmo setup par+timeframe+direção), consumido sempre que o sinal passa pela verificação.
- **D5 – UI:** React Navigation (tabs no celular, sidebar no iPad via `useWindowDimensions` + breakpoint 768 dp).

## 5. Árvore de pastas

```
chartlens/
├── CLAUDE.md
├── app.config.ts                  # (Marco 2) config Expo + plugins
├── package.json                   # (Marco 2)
├── assets/{sounds,images}/
├── docs/
├── examples/signal.example.json
├── plugins/                       # config plugins do prebuild
│   └── withSharedSwiftSync.js          # (Marco 4) copia Shared/*.swift para o target da extensão
├── modules/screen-capture/        # módulo Expo local
│   ├── expo-module.config.json
│   ├── src/index.ts               # API JS tipada (ScreenCaptureModuleApi)
│   ├── android/.../screencapture/ # Kotlin: ScreenCaptureModule, CaptureService, RoiCropper, FrameWriter
│   ├── contract/                  # JSONs de exemplo do contrato nativo (validados por Jest e XCTest)
│   └── ios/                       # Swift: ScreenCaptureModule + Shared/ (fonte única do código compartilhado) + Tests/ + Package.swift
├── targets/broadcast-upload/      # Broadcast Upload Extension (@bacons/apple-targets): SampleHandler.swift, FrameProcessor.swift, expo-target.config.js
│   └── Shared/                    # GERADO (gitignored): cópia de modules/screen-capture/ios/Shared feita por plugins/withSharedSwiftSync.js
├── src/
│   ├── contracts/                 # ✅ frame.ts, signal.ts, settings.ts, native.ts, index.ts
│   ├── core/
│   │   ├── indicators/            # rsi, movingAverages, supportResistance
│   │   ├── patterns/              # engulfing, pinBar, breakout
│   │   ├── confluence/            # score + confiança + cooldown
│   │   └── vision/                # parse de OCR (par, timeframe, preço), escala de preço
│   ├── services/                  # captureBridge, signalEngine, notifications, storage, history
│   ├── state/                     # stores Zustand
│   ├── hooks/ components/ theme/ i18n/ utils/ navigation/
│   └── screens/
│       ├── Dashboard/             # status, FPS 1–3, preview da ROI, último sinal
│       ├── RoiCalibrator/         # overlay para enquadrar o gráfico
│       ├── Rules/                 # indicadores, confluência mínima, horários
│       └── History/               # sinais, print, par, direção, score, Win/Loss manual
└── __tests__/{core,contracts,fixtures}/
```
`android/` e `ios/` são gerados por `expo prebuild` e ficam no `.gitignore`; qualquer ajuste nativo passa por config plugin.

## 6. Contratos (resumo)

| Contrato | Arquivo | Papel |
|---|---|---|
| `NativeFrameEvent` / `NativeStatusEvent` | `src/contracts/native.ts` | Nativo → RN: caminho do JPEG recortado e estado da captura |
| `AnalyzedFrame` (`Candle`, `FrameOcr`, `PriceScale`) | `src/contracts/frame.ts` | Saída do pipeline de visão |
| `Signal` (`SignalReason`) | `src/contracts/signal.ts` | Sinal educacional com score, confiança, expiração e marcação Win/Loss |
| `AppSettings` (`IndicatorSettings`, `ConfluenceSettings`, `ScheduleSettings`, `CaptureSettings`, `AlertSettings`) | `src/contracts/settings.ts` | Configurações + `DEFAULT_SETTINGS` + `sanitizeSettings()` |

Score (`src/core/confluence/confluence.ts`): cada indicador ativo que tem opinião vota CALL/PUT com força 0..1. Referência = soma dos (`minAgreeingIndicators` + 1) maiores pesos entre os indicadores ativos; contribuição = 100 × força × peso / referência; score = soma da direção vencedora − 0,5 × soma da direção contrária (limitado a 0..100). Emite sinal se `score >= minScore` **e** `agreeing >= minAgreeingIndicators`; depois o pipeline aplica horário (`isWithinSchedule`) e cooldown.

## 7. Marcos de implementação

### Marco 1 — Fundação ✅ (concluído)
Árvore de pastas, contratos TS/JSON, `sanitizeSettings`, este plano.
Critério: `tsc --strict` sem erros nos contratos; `sanitizeSettings(null)` retorna `DEFAULT_SETTINGS`.

### Marco 2 — Motor de indicadores + UI base + notificações ✅ (concluído)
- `core/indicators` (SMA, EMA, RSI de Wilder, suporte/resistência por pivôs), `core/patterns` (engolfo, pin bar, rompimento), `core/confluence` (votos, score, horário, cooldown), `core/engine.ts` (`analyzeFrame`, função pura), `core/simulation` (simulador de candles com cenários de COMPRA/VENDA), `core/stats.ts`.
- `services/notifications.ts` (canal Android, som, vibração, banner, expiração, cooldown), `services/signalPipeline.ts` (frame → análise → cooldown/notificação → histórico), `services/historyRepo.ts` (SQLite), `services/monitor.ts` (loop 1–3 fps com descarte de frames).
- Telas: Onboarding (aceite de risco), Monitoramento, Calibrador de ROI (overlay arrastável), Indicadores & Regras, Histórico (Win/Loss manual). Responsivo: abas laterais e duas colunas a partir de 768 dp.
- Fonte de dados: **simulador** (a captura real é dos Marcos 3 e 4). O Histórico ainda não tem print (`screenshotUri = null`).
- Verificação feita: `npx tsc --noEmit` sem erros; `npx jest` com 44 testes (RSI contra série de referência, padrões, score, agenda com virada de meia-noite, cooldown, serviço de notificações com API injetada, ROI); `expo prebuild` Android e iOS gerando os sons em `res/raw` e no bundle.
- Ainda NÃO verificado (precisa de aparelho): som/vibração reais, canal Android, banner em primeiro plano, gestos do calibrador, aparência no iPad. Checklist abaixo.

### Marco 3 — Android: captura de tela + ROI ✅ (código pronto; falta validar em aparelho)
- `modules/screen-capture` (módulo Expo local, Kotlin): `ScreenCaptureModule` (ponte JS), `ScreenCaptureService` (Foreground Service `mediaProjection` + notificação persistente com ação Parar), `CaptureEngine` (VirtualDisplay + ImageReader, recorte da ROI, redução, JPEG em cache, detecção de tela preta e de frame repetido, rotação), `CaptureBus`, `RoiMath` (matemática pura testável), `AndroidManifest.xml` (permissões + `<service foregroundServiceType="mediaProjection">`, mesclado ao app no build).
- Ponte TS: `modules/screen-capture/src/ScreenCaptureModule.ts` (tipos), `src/services/screenCapture.ts` (fachada + `CaptureError`), `src/services/captureController.ts` (permissão de notificação, start/stop, eventos, sincroniza ROI/FPS ao vivo, quadro de referência), `src/state/captureStore.ts`.
- UI: Dashboard com fonte "Simulação | Captura de tela" (preview ao vivo da ROI, FPS medido, contadores, aviso de conteúdo protegido); Calibrador com quadro de referência real como fundo (captura atrasada de 8 s para abrir o app da corretora).
- Contrato `native.ts` ampliado: `blackFrameSuspected`, `duplicateOfPrevious`, `sourceWidthPx/HeightPx`, `NativeSnapshot`, novos códigos de erro.
- Verificado aqui: Kotlin compila sem erros contra `android.jar` (API 34) com stubs da API do Expo; 14 testes JVM (`RoiMath`, `FrameCache`) passam; `tsc` limpo; 52 testes Jest; autolinking encontra o módulo; `expo prebuild` ok.
- NÃO verificado (sem Gradle/aparelho): build Gradle real, mesclagem do manifest, diálogo de consentimento, serviço em primeiro plano, captura, rotação, comportamento por fabricante. Checklist na seção 9.
- Escopo: este marco entrega o recorte da ROI (JPEG + eventos). Leitura de candles/OCR a partir dele é do Marco 5; os sinais continuam vindo do simulador.

### Marco 4 — iOS/iPadOS: ReplayKit + App Group ✅ (código pronto; falta validar em aparelho)
Entregue: estrutura da Broadcast Upload Extension, App Group, ponte de status/último quadro, contrato compartilhado e limites de memória/Xcode documentados (seção 10).
- Extensão: `targets/broadcast-upload/` (`SampleHandler` + `FrameProcessor`), gerada no `expo prebuild` pelo `@bacons/apple-targets` (tipo `broadcast-upload`, modo `SampleBuffer`).
- Módulo iOS: `modules/screen-capture/ios/ScreenCaptureModule.swift` (mesmo contrato `start/stop/updateRoi/updateFps/getStatus/captureSnapshot` + eventos `onFrame/onStatus` do Android).
- Código compartilhado app+extensão (fonte única `modules/screen-capture/ios/Shared`): `SharedConstants`, `SharedContract`, `AppGroupStore`, `DarwinNotifier`, `RoiMath`, `MemoryGuard`.
- Verificado aqui: `expo prebuild --platform ios` gera o target embutido no app, bundle id `<app>.broadcastupload`, entitlements com o App Group nos dois alvos, Info.plist `com.apple.broadcast-services-upload` + `RPBroadcastProcessModeSampleBuffer`, frameworks e os `.swift`; autolinking Apple encontra o pod; fixtures do contrato e sincronização do `Shared` testadas em Jest (61 testes); `tsc` limpo.
- **NÃO verificado**: nenhum Swift foi compilado (este ambiente não tem toolchain Swift nem Xcode), portanto o código Swift e os testes XCTest podem ter erros de compilação a corrigir no primeiro build; nada foi executado em aparelho. Veja riscos e checklist na seção 10.
- Fora do escopo do marco (vai para o 5): leitura de candles, motor em Swift, OCR e sinais a partir da captura real.

### Marco 5 — Visão (candles + OCR), motor em Swift e fechamento
- **Porta do motor para Swift** (decisão D1): `Shared/Engine/*.swift` (RSI, SMA/EMA, suporte/resistência, engolfo, pin bar, rompimento, confluência, cooldown, agenda) compilado na extensão. Vetores de teste compartilhados: um script TS gera `__tests__/fixtures/golden/*.json` (candles + settings -> votos, score, direção) e os testes TS, XCTest e JUnit/Kotlin (se aplicável) conferem o mesmo resultado.
- **Candles**: varredura de colunas (cor verde/vermelha, corpo, pavios) em Kotlin e Swift (barata, permitida na extensão); escala de preço por dois rótulos do eixo.
- **OCR (par/timeframe/preço)**: ML Kit (Android) e Vision (iOS) **somente no app principal** ou em serviço Android; a extensão iOS lê par/timeframe do App Group (OCR do app ou escolha manual). Nada de OCR pesado na extensão.
- Sinais a partir da captura real, notificação local disparada pela extensão (`UNUserNotificationCenter`, a validar em aparelho), histórico com print do momento, Win/Loss.
- Hardening: fixtures de screenshots em `__tests__/fixtures/screenshots`, todos os `NativeCaptureErrorCode` tratados na UI, checklist de distribuição (seção 3).
- Critério: acurácia de leitura de candles >= meta nos fixtures; fluxo completo captura -> sinal -> notificação -> histórico em Android e iOS; paridade dos vetores dourados nas três linguagens.

## 8. Como rodar (Marco 2)

```bash
npm install
npx jest                 # testes
npx tsc --noEmit         # tipos
npx expo prebuild        # gera android/ e ios/ (sons e plugins vêm do app.config.ts)
npx expo run:android     # ou: npx expo run:ios   (precisa de dev client; Expo Go não serve)
```

Checklist manual em aparelho real (Marco 2):
1. Aceitar o aviso de risco; reabrir o app e confirmar que não pede de novo.
2. Regras → "Testar notificação": banner, som e vibração; depois trocar som/vibração e testar de novo (Android cria canal novo).
3. Monitoramento → iniciar → "Simular COMPRA": sinal aparece e notificação dispara; um segundo disparo antes do cooldown deve ser suprimido (contador sobe).
4. Calibrador: arrastar/redimensionar a ROI e reabrir o app; a ROI deve persistir.
5. Histórico: marcar Win/Loss; reabrir o app; marcações persistem.
6. iPad (ou emulador >= 768 dp): abas laterais e layout em duas colunas.

## 9. Marco 3 — como funciona e como validar (Android)

Fluxo: `captureController.start()` → permissão de notificação → módulo abre o diálogo do sistema (`createScreenCaptureIntent`) → resultado entra no módulo → `startForegroundService` com o consentimento → o serviço chama `startForeground(tipo mediaProjection)` e só então `getMediaProjection` → `CaptureEngine` cria o `VirtualDisplay` → a cada 1/FPS s lê o último frame, recorta a ROI, reduz (<= `maxWidthPx`), grava JPEG em `cacheDir/chartlens/frames` (últimos 40) e emite `onFrame` com o `file://` URI.

Decisões e limites do Android:
- A ROI é normalizada sobre o que foi capturado. Se o usuário compartilhar só o app da corretora (Android 14+), o quadro é o do app; calibre a ROI **com a captura ativa** (quadro de referência), assim ROI e captura sempre coincidem.
- Tela preta: `FLAG_SECURE` faz o sistema entregar preto. Após 5 frames pretos seguidos o módulo avisa `SECURE_CONTENT_BLOCKED` (o app não contorna).
- Fundo escuro de gráfico (ex.: #0B1220) não é tratado como tela preta (limiar de luminância 12).
- Frames idênticos reaproveitam o arquivo anterior (`duplicateOfPrevious`), poupando disco e CPU.
- Notificações desativadas: o módulo recusa iniciar (`NOTIFICATIONS_DISABLED`), pois o aviso permanente é obrigatório.
- Se o usuário parar pelo chip do sistema, o status vira `STOPPED_BY_SYSTEM`; pelo botão Parar da notificação, `STOPPED_BY_USER`.
- Recarregar o JS não encerra a captura; `getStatus()` ressincroniza.
- Limite de captura: lado maior 2560 px (2 buffers RGBA vivos). Fabricantes podem matar o serviço por economia de bateria.
- **Token de consentimento (MediaProjection)**: o `resultData` do diálogo vale para UMA projeção e expira; no Android 14+ reutilizá-lo (ou criar um segundo `VirtualDisplay` na mesma projeção) lança `SecurityException`. O app nunca guarda token: cada `start()` abre um diálogo novo. `SecurityException` em `getMediaProjection`/`createVirtualDisplay` vira `PROJECTION_TOKEN_INVALID`. Quando o sistema ou o usuário encerra a projeção (chip, bloqueio de tela, revogação), `MediaProjection.Callback.onStop` encerra serviço e motor e publica `STOPPED_BY_SYSTEM` com `PROJECTION_REVOKED`; o JS descarta o preview e pede nova autorização no próximo Iniciar.
- **Cache de JPEGs** (`FrameCache.kt`, testado na JVM): no máximo 40 quadros no disco durante a captura (`prune` a cada quadro), limpeza total ao parar (na própria thread do motor, depois de qualquer quadro em andamento) e ao iniciar (sobras de sessão morta). O snapshot do calibrador é mantido ao parar e removido no próximo início.

Checklist em aparelho Android real (use `expo prebuild` + `expo run:android`):
1. Dashboard → Fonte: Captura de tela → Iniciar: diálogo do sistema; notificação "ChartLens está lendo a tela" com botão Parar.
2. Recusar o diálogo: estado volta a Parada com mensagem clara. Negar notificações do app: início recusado com instrução.
3. Capturar 10 min a 1, 2 e 3 fps: FPS medido próximo do configurado, sem crescimento de memória, "Intervalos perdidos" ~0.
4. Calibrador: Capturar referência (8 s) abrindo o gráfico; ajustar a ROI e ver o preview do Dashboard mudar sem reiniciar.
5. Abrir app com `FLAG_SECURE` (ex.: app de banco): aviso de conteúdo protegido após ~5 frames.
6. Girar o aparelho: captura continua e o recorte segue a ROI.
7. Parar pelo botão da notificação e pelo chip do sistema: estados corretos, notificação some.
8. Matar o app pelo multitarefa com captura ativa e reabrir: sem crash; estado coerente.
9. **Token revogado**: com a captura ativa, toque no chip/aviso de compartilhamento do sistema e pare, ou bloqueie a tela. Esperado: estado "Encerrada pelo sistema" com `errorCode = PROJECTION_REVOKED`, notificação some, serviço encerra, preview some. Depois toque em Iniciar: o diálogo de autorização aparece de novo (o app nunca reutiliza token).
10. **Token expirado/já usado**: (a) inicie, pare e inicie de novo várias vezes: cada início abre um diálogo novo e funciona; (b) opcional, com adb: deixe o diálogo aberto por minutos antes de aceitar e confirme que o resultado é sucesso ou `PROJECTION_TOKEN_INVALID` com a mensagem "autorize novamente", nunca crash nem captura "meio ligada".
11. **Cache de 40 JPEGs**: com `adb shell run-as com.chartlens.app ls cache/chartlens/frames | wc -l` durante 5 min de captura a 3 fps, o número nunca passa de 40 (+1 snapshot). Ao parar (botão, chip ou revogação) a pasta fica só com o snapshot do calibrador (ou vazia). Ao iniciar uma nova sessão a pasta é zerada. Force-stop do app e reabra: sem arquivos órfãos depois de iniciar.

Testes automatizados:
```bash
npx jest && npx tsc --noEmit
# Kotlin puro (JUnit): modules/screen-capture/android/src/test (rode com ./gradlew :screen-capture:testDebugUnitTest após o prebuild)
```

## 10. Marco 4 — iOS/iPadOS: arquitetura, memória e Xcode

### Estrutura
```
App (ChartLens)                         Extensão (BroadcastUpload, outro processo)
 ScreenCaptureModule.swift               SampleHandler: RPBroadcastSampleHandler
   |  start: RPSystemBroadcastPickerView    processSampleBuffer: guarda só o ÚLTIMO CVPixelBuffer
   |  config.json  ------------------>      timer (1..3 fps) -> FrameProcessor (CoreImage):
   |  Darwin: config/stop/snapshotReq         orientação -> recorte da ROI -> redução -> JPEG
   |  <---- status.json / latest_frame.json   -> frames/frm_<sessão>_<n>.jpg (máx. 40)
   |  <---- Darwin: status/frame/snapshotReady heartbeat de status a cada 4 s
        App Group: group.<bundle id>/chartlens/{status,latest_frame,config,snapshot}.json + frames/
```
- **App Group**: `group.com.chartlens.app`, declarado em `app.config.ts` (`ios.entitlements`) e espelhado na extensão por `targets/broadcast-upload/expo-target.config.js`. No Swift ele é DERIVADO do bundle id (`SharedConstants.appGroupId`), então não existe segunda cópia para dessincronizar. Extensão: `<app>.broadcastupload`.
- **Ponte de status/último quadro**: a extensão escreve JSON atômico no App Group e emite uma notificação Darwin (sem payload) para acordar o app; o módulo lê o arquivo e emite `onStatus`/`onFrame` com o mesmo contrato do Android. Ao voltar ao primeiro plano (`OnAppBecomesActive`) o módulo ressincroniza, pois o app suspenso perde notificações Darwin.
- **Morte silenciosa da extensão** (jetsam): a extensão regrava `status.json` a cada ~4 s; RUNNING sem batimento há mais de 15 s vira `STOPPED_BY_SYSTEM` + `EXTENSION_MEMORY_LIMIT` (`StatusFreshness`), checado também por um watchdog de 5 s enquanto o app está ativo.
- **Início**: só por ação do usuário no seletor do iOS. O módulo dispara o botão interno do `RPSystemBroadcastPickerView` por código (técnica conhecida, depende da estrutura interna da view); se a Apple mudar isso o usuário inicia pelo Centro de Controle (gravação de tela -> ChartLens) e o app percebe igual. Seletor cancelado: sem callback do iOS; o módulo rejeita com `BROADCAST_NOT_STARTED` 10 s depois que o app volta a ficar ativo sem RUNNING (e em 120 s no pior caso).
- **Parada**: o app pede `stop` à extensão (Darwin) e ela chama `finishBroadcastWithError` (o iOS mostra o texto ao usuário). O usuário também pode parar pelo Centro de Controle/indicador vermelho (`broadcastFinished`).
- **Quadro de referência** (Calibrador): `captureSnapshot` pede à extensão um JPEG da tela inteira (540 px de largura) do último buffer retido; ignorado sob pressão de memória (o app recebe `NO_FRAME_YET`).
- **Limpeza do cache**: igual ao Android (40 JPEGs; limpa ao parar e ao iniciar; snapshots mantidos ao parar).

### Contrato compartilhado
- TypeScript: `src/contracts/native.ts` (+ `nativeGuards.ts` valida em tempo de execução tudo que chega do nativo).
- Swift: `Shared/SharedContract.swift` (mesmos nomes de estados/códigos; `toDictionary()` gera exatamente as chaves do TS).
- Prova de que não divergem: `modules/screen-capture/contract/*.json` são lidos pelo Jest (`native-contract.test.ts`) e pelo XCTest (`ContractTests`, que compara o conjunto de chaves). Mudou o contrato? Mude os três lugares e os JSONs.

### Limites reais de memória (extensão)
| Item | Valor | Observação |
|---|---|---|
| Teto do iOS para Broadcast Upload Extension | ~50 MB de `phys_footprint` | Número não publicado oficialmente pela Apple; é o valor amplamente documentado e observado. Passou, o processo é morto sem aviso (jetsam). Trate como teto absoluto. |
| Orçamento do ChartLens | normal < 30 MB | operação plena |
| Nível "elevado" | >= 30 MB | JPEG com qualidade <= 65 e largura <= 540 px |
| Nível "crítico" | >= 38 MB | descarta frames (conta em `droppedSinceLast`) |
| Nível "fatal" | >= 44 MB | encerra com `EXTENSION_MEMORY_LIMIT` e mensagem ao usuário, antes do jetsam |
- Como se mantém dentro do orçamento: um único `CVPixelBuffer` retido (modelo "pull"), `autoreleasepool` por ciclo, `CIContext` sem cache de intermediários, só o recorte já reduzido é renderizado, amostra de 48x48 (9 KB) para preto/duplicado, nenhum `UIImage`/`Data` da tela inteira. A leitura vem de `MemoryProbe.footprintBytes()` (`task_vm_info`), a mesma métrica do jetsam.
- Proibido na extensão: OCR/Vision/Core ML, SwiftUI/UIKit pesado, bibliotecas grandes, cache de imagens, `print` volumoso.
- **Os limiares 30/38/44 MB são valores de projeto, não medidos**: meça no aparelho (checklist) e ajuste `MemoryPolicy`. Os testes XCTest só garantem a lógica (níveis, ordem, teto < 50 MB).

### Xcode, assinatura e build
- **Xcode 16 ou mais novo**: o `@bacons/apple-targets` v5 usa grupos de arquivos sincronizados (`PBXFileSystemSynchronizedRootGroup`); todo arquivo em `targets/broadcast-upload/` (incluindo `Shared/`) entra no target sem editar o projeto.
- `APPLE_TEAM_ID` no ambiente (vira `ios.appleTeamId`): sem ele o prebuild avisa e o Xcode não assina nenhum dos dois alvos.
- Apple Developer: registre **dois** App IDs (`com.chartlens.app` e `com.chartlens.app.broadcastupload`), habilite **App Groups** nos dois com `group.com.chartlens.app`, e gere um perfil de provisionamento para cada. Sem isso `AppGroupStore()` retorna nil e o app rejeita o início com `SERVICE_START_FAILED` e a mensagem do App Group. Com EAS Build, confira com `eas credentials` que a extensão recebeu credenciais próprias.
- **Simulador não serve**: transmissão do ReplayKit exige aparelho real (iPhone e iPad).
- Depois de editar qualquer arquivo em `modules/screen-capture/ios/Shared`, rode `npx expo prebuild` de novo (o plugin copia para a extensão). A cópia em `targets/broadcast-upload/Shared` é gerada e está no `.gitignore`.
- Depurar a extensão: no Xcode escolha o scheme **BroadcastUpload**, Run, selecione o app ChartLens quando pedir, inicie a transmissão pelo app e use o medidor de memória do Xcode (o limite vale também em Debug, e o depurador anexado consome um pouco). Para medir de verdade: Instruments (Allocations, Memory Graph) em build Release. Mortes por memória aparecem em Ajustes > Privacidade > Análises > Dados de análise (`JetsamEvent-*.ips`, motivo `per-process-limit`).

### Limitações do iOS que a UI precisa deixar claras
- Início sempre manual (seletor do sistema, contagem de 3 s) e indicador vermelho visível durante a transmissão; sem início silencioso.
- Conteúdo protegido (DRM/FLAG equivalente) chega preto: o app avisa (`SECURE_CONTENT_BLOCKED`), não contorna.
- Bloqueio de tela, chamada ou outra gravação podem pausar/encerrar a transmissão (testar o comportamento por versão do iOS).
- Com o app em segundo plano a extensão continua; a UI só atualiza ao voltar (ressincronização).

### Riscos conhecidos do Marco 4 (validar primeiro)
1. Nenhum Swift foi compilado; espere corrigir erros no primeiro build.
2. Disparo programático do seletor (botão interno do `RPSystemBroadcastPickerView`).
3. Memória real da extensão com `CIContext` e retenção de um `CVPixelBuffer`; pode exigir ajustar os limiares ou trocar para vImage.
4. Entrega de notificações Darwin com o app recém-reativado (há ressincronização por arquivo como rede de segurança).
5. Comportamento da extensão com tela bloqueada e em Split View/Stage Manager no iPad (ROI é normalizada, mas a orientação do buffer precisa ser conferida).

### Checklist em aparelho (iPhone e iPad reais)
1. Prebuild, abrir `ios/ChartLens.xcworkspace`, definir o time de assinatura nos DOIS targets e rodar o scheme ChartLens. Confirmar App Group nos dois (aba Signing & Capabilities).
2. Dashboard -> Captura de tela -> Iniciar: seletor aparece com "ChartLens"; tocar em Iniciar transmissão; após a contagem, estado "Capturando" e preview da ROI.
3. Recusar/cancelar o seletor: em ~10 s o app mostra `BROADCAST_NOT_STARTED` e permite tentar de novo.
4. 10 min a 1, 2 e 3 fps com o medidor de memória do Xcode: `phys_footprint` estável abaixo de 30 MB; anote o pico e ajuste `MemoryPolicy`.
5. Botão Parar do app e Parar pelo Centro de Controle: estados `STOPPED_BY_USER`, preview some, pasta `frames/` do App Group vazia (ou só snapshot).
6. Forçar morte da extensão (ex.: aumentar a ROI/qualidade ao máximo até exceder memória, ou `kill` pelo Xcode): em <= 15 s o app mostra `EXTENSION_MEMORY_LIMIT`.
7. Girar o aparelho e usar Split View no iPad: o recorte continua sobre o gráfico.
8. App com conteúdo protegido (ex.: vídeo com DRM): aviso de conteúdo protegido.
9. Calibrador: Capturar referência (8 s) com a transmissão ativa mostra a tela real; ajustar a ROI muda o preview sem reiniciar.
10. Rodar `swift test` em `modules/screen-capture/ios` (macOS/CI) para os testes XCTest da lógica compartilhada.
