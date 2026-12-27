# ChartLens — Análise técnica visual educacional (RN + módulos nativos)

> Este arquivo é a fonte de verdade para qualquer sessão de desenvolvimento (humana ou do Claude).
> Leia inteiro antes de escrever código. Atualize o status dos marcos ao concluir cada um.

## 1. Propósito e limites inegociáveis

- Ferramenta **educacional** de análise técnica visual para gráficos de curto prazo.
- **Não** executa ordens, **não** clica, **não** automatiza nenhuma corretora, **não** injeta toques, **não** usa AccessibilityService para interagir com apps de terceiros.
- **Não garante lucro.** O aviso de risco (`RISK_DISCLAIMER_PT`, `src/contracts/signal.ts`) aparece: no onboarding (aceite obrigatório, grava `riskAcknowledgedAtMs`), no rodapé do Dashboard, em toda notificação de sinal e em cada item do Histórico.
- Processamento **100% local**. Nenhum frame, print ou sinal sai do dispositivo. O app não tem analytics próprio. **Ressalva:** o SDK ML Kit (OCR) processa a imagem no aparelho, mas pode enviar métricas de uso/diagnóstico ao Google; declare isso na política de privacidade antes de publicar.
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

> **Escopo atual: somente Android.** iOS/iPadOS está pausado; ver `docs/ios-pausado.md`.

### Distribuição (risco de produto)
- A política do Google Play proíbe apps que ofereçam negociação de opções binárias; a política de anúncios do Google também trata sinais/software para opções binárias como proibidos. A Apple proíbe apps que facilitam negociação de opções binárias. Este app não negocia, mas o enquadramento "sinais para opções binárias" pode ser rejeitado. Antes de publicar, ler as políticas vigentes e considerar posicionamento neutro (análise técnica de gráficos), distribuição por APK/TestFlight e consulta jurídica local. Referência: https://support.google.com/googleplay/android-developer/answer/9876821

## 4. Decisões de arquitetura

- **D0 – Módulo nativo:** Expo Modules API (`modules/screen-capture`), construído sobre JSI, com eventos tipados (`NativeCaptureEvents`). Atende ao requisito de ponte nativa sem `NativeEventEmitter` legado. O frame **não** atravessa a bridge: só o `fileUri` do JPEG já recortado.
- **D1 – Onde roda o motor:** TypeScript, no processo do app Android (o serviço em primeiro plano mantém o processo vivo). Em segundo plano os timers JS do React Native pausam, por isso a análise é movida só pelos eventos `onFrame`. **Precisa ser validado em aparelho** (checklist 10, item 6). Porta para Swift: pausada.
- **D2 – Visão:** Kotlin lê o JPEG do `FrameCache` (`CandleScanner`, varredura de colunas; `FrameReader`, ML Kit Text Recognition). TypeScript (`core/vision/reading.ts`) interpreta par, timeframe, escala de preço e OHLC. Sem escala confiável: `priceUnit = 'NORMALIZED'`.
- **D3 – Estado/Storage (atualizado no Marco 2):** Zustand; configurações em `expo-sqlite/kv-store` (leitura síncrona na inicialização, sempre validadas por `sanitizeSettings`); histórico em SQLite (`expo-sqlite`). MMKV foi descartado para não depender de módulos nativos extras. Prints dos sinais são copiados para `filesDir/chartlens/history` e apagados com "Apagar histórico". `allowBackup=false` impede backup em nuvem.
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
| `NativeFrameReading` | `src/contracts/native.ts` | Kotlin → RN: candles em pixels + linhas de OCR |
| `AnalyzedFrame` (`Candle`, `FrameOcr`, `PriceScale`) | `src/contracts/frame.ts` | Saída do pipeline de visão |
| `Signal` (`SignalReason`) | `src/contracts/signal.ts` | Sinal educacional com score, confiança, expiração e marcação Win/Loss |
| `AppSettings` v3 (`OperationSettings`, `ReadingSettings`, `IndicatorSettings`, `ConfluenceSettings`, `ScheduleSettings`, `CaptureSettings`, `AlertSettings`) | `src/contracts/settings.ts` | Configurações + `DEFAULT_SETTINGS` + `sanitizeSettings()` |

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

### Marco 4 — iOS/iPadOS ⏸ PAUSADO
Ver `docs/ios-pausado.md`.

### Marco 5 — Android: visão, sinais reais e fechamento (código pronto; falta validar em aparelho)
- Leitura: `CandleScanner.kt`, `FrameReader.kt`, `core/vision/reading.ts`, `services/liveAnalyzer.ts`.
- Sinais: motor do Marco 2 (inalterado), alimentado pela captura; `LiveAnalysisCard` no Dashboard.
- Alertas: confiança mínima, banner, horário silencioso (`AppSettings` `schemaVersion` 2; valores v1 são migrados por `sanitizeSettings`). Fallback manual de par/timeframe. Preço não tem fallback manual (ficaria desatualizado).
- Histórico: print do momento; `VOID` é exibido como "Expirado".
- Vetores dourados: `__tests__/fixtures/golden/engine.json` (regenerar: `UPDATE_GOLDEN=1 npx jest golden`).
- Verificado sem aparelho: Jest, `tsc`, bundle Android, prebuild; `CandleScanner` compilado na JVM (1498/1500 candles em JPEGs **sintéticos**).
- **Não verificado:** compilação Gradle de `FrameReader`/módulo com ML Kit, precisão em gráficos reais, execução em segundo plano.
- Meta antes de confiar nos sinais: >= 95% dos candles corretos em 20 prints reais da plataforma usada.

## 8. Como rodar (Marco 2)

```bash
npm install
npx jest                 # testes
npx tsc --noEmit         # tipos
npx expo prebuild -p android
npx expo run:android     # precisa de dev client; Expo Go não serve
```

Checklist manual em aparelho real (Marco 2):
1. Aceitar o aviso de risco; reabrir o app e confirmar que não pede de novo.
2. Regras → "Testar notificação": banner, som e vibração; depois trocar som/vibração e testar de novo (Android cria canal novo).
3. Monitoramento → iniciar → "Simular COMPRA": sinal aparece e notificação dispara; um segundo disparo antes do cooldown deve ser suprimido (contador sobe).
4. Calibrador: arrastar/redimensionar a ROI e reabrir o app; a ROI deve persistir.
5. Histórico: marcar Win/Loss; reabrir o app; marcações persistem.
6. Tablet (ou emulador >= 768 dp): abas laterais e layout em duas colunas.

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

## 10. Pipeline Android de ponta a ponta

```
MediaProjection -> CaptureEngine (recorte da ROI, JPEG, cache de 40) -> onFrame
 -> LiveAnalyzer (ignora repetido/preto; 1 frame por vez)
 -> readFrame (Kotlin: candles + OCR) -> buildAnalyzedFrame (TS)
 -> analyzeFrame (confluência) -> filtro de confiança -> cooldown -> silêncio -> notificação
 -> saveScreenshot -> SQLite -> marcação manual Win / Loss / Expirado
```
Premissas da leitura: velas verde (alta) e vermelha (baixa) com 3 px ou mais; **sem volume nem indicadores verdes/vermelhos** na ROI; o eixo de preços dentro da ROI, à direita, para haver preço.
A expiração conta a partir do sinal, não do fechamento da vela. O candle em formação é analisado, então o padrão pode desaparecer antes de a vela fechar.

### Checklist do Marco 5 (aparelho real; rode antes o da seção 9)
1. `npx expo run:android` compila; `./gradlew :screen-capture:testDebugUnitTest` passa.
2. ROI com gráfico e eixo de preços: contagem de candles e preço conferem com a tela.
3. Par e timeframe lidos; cubra-os e confirme o fallback manual.
4. Compare 20 prints reais com a leitura e registre a taxa de acerto.
5. Com score mínimo 40 e 1 indicador (só para teste): notificação, print e item no Histórico; cooldown suprime repetição. Restaure os padrões depois.
6. **Segundo plano:** app da corretora em primeiro plano e tela ligada por 15 min; os sinais continuam chegando. Repita com economia de bateria ativa.
7. Confiança mínima Alta descarta Média; banner desligado não flutua; horário silencioso salva sem avisar.
8. Marcar Win/Loss/Expirado, reabrir o app e conferir.
9. Token revogado (chip do sistema ou bloqueio de tela): estado encerrado, sem novos sinais; Iniciar pede nova autorização.
10. Parar: cache sem frames; prints do histórico permanecem. Apagar histórico: `adb shell run-as com.chartlens.app ls files/chartlens/history` vazio.
11. Aviso permanece na bandeja após a expiração se o JS estiver em segundo plano (limitação conhecida).

> Ferramenta educacional. Sinais erram, não há garantia de lucro e operar pode levar à perda total do capital.

## 11. Regras de operação na captura real (padrão: fechamento de M5)

- Avaliação só entre 1 s e `closeWindowSeconds` (padrão 5 s, 2..15) após `:00`, `:05`, `:10`…, pelo relógio do aparelho (use hora automática). Gráfico em M5.
- Vela fechada = a que segue o histórico da última leitura anterior à virada (até 60 s antes). Exige a vela nova detectada; na dúvida, não dispara.
- Filtro obrigatório: médias (rápida x lenta) + suporte/resistência ou rompimento + RSI >= 55 ou <= sobrevenda (compra; venda espelhada) + corpo >= 35% na direção + no máximo 4 corpos fracos nas últimas 10. Vale mesmo que esses indicadores estejam desligados em Regras.
- Score = média dos três pilares, +5 por padrão a favor, -10 por padrão contra; mínimo = `minScore`.
- Expiração 60 s. Processamento além da janela: salvo como `Expirado` (VOID), sem aviso. Frames capturados depois da janela são ignorados.
- Preço não lido ou inconsistente: score máximo 79 (nunca Alta) e "PREÇO NÃO LIDO" na notificação e no Histórico. Par e timeframe têm fallback manual.
- Padrões: confiança mínima Média, cooldown 240 s, um resultado por virada.
- Desativando "Só no fechamento de M5", volta a análise contínua (sem verificador de atraso).
- **Gráfico:** volume e indicadores verdes/vermelhos desativados.
- Validar no aparelho: atraso entre a virada e o aviso, diferença de relógio para a plataforma, frequência de "Vela nova ainda não detectada" e de sinais (o filtro é restritivo; podem passar horas sem nenhum).

> Ferramenta estritamente educacional. Sinais podem errar, nenhuma regra aqui foi testada como lucrativa, não há garantia de lucro, o app não clica nem opera em corretoras e há risco de perda total do capital.
