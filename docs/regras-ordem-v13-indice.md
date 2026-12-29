# Índice de Consulta — Ordem Paranormal RPG (v1.3)

Documento auxiliar interno para orientar o desenvolvimento do **Kaiser-OP** e facilitar a consulta normativa ao livro oficial de regras pelo Antigravity.

> **Aviso de uso e direitos autorais:** este arquivo contém apenas metadados bibliográficos, estrutura de sumário, mapeamento temático e referências de páginas para consulta técnica. O livro original deve permanecer preservado, inalterado e **fora** do bundle público e do controle de versão remoto.

---

## 1. Identificação do Documento Oficial

| Campo | Valor verificado |
| --- | --- |
| **Arquivo original** | `ordem-paranormal-rpg-v1-3-lyfxjj (1).pdf` (raiz do repositório `e:\GitHub\kaiser-op\`) |
| **Formato** | PDF 1.6 (`%PDF-1.6`), sem proteção por senha, íntegro (`%%EOF` válido) |
| **Tamanho** | 188.549.072 bytes (~179,8 MB) |
| **Título** | *Ordem Paranormal RPG — Livro de Regras* |
| **Edição / Versão** | **3ª Edição — Dezembro de 2024 \| v1.3** |
| **ISBN** | `978-65-88634-13-4` |
| **Editora** | Jambô Editora (Porto Alegre, RS) |
| **Autores / Desenvolvimento** | Cellbit (Rafael Lange), Dan Ramos, Felipe Della Corte, Guilherme Dei Svaldi, Pedro Coimbra, Silvia Sala, Rafael Dei Svaldi |
| **Páginas** | 332 páginas no PDF (320 páginas de miolo + 10 páginas pré-miolo + 2 contracapas) |
| **Outros livros no repositório** | Nenhum outro documento de regras encontrado na pasta do projeto |

### Conversão exata de paginação (Livro ↔ PDF)

O PDF contém 10 páginas preliminares (sobrecapa, guardas ilustradas, carta do autor, capa dura, registros de atualizações v1.3/v1.2 e folha preta) antes da página 1 do miolo (folha de rosto):

- **`página_PDF (1-indexed) = página_livro + 10`**
- **`índice_WinRT (0-indexed) = página_livro + 9`**

Exceções preliminares (fora da numeração do miolo):
- **PDF pág. 1:** Sobrecapa frontal (marcação `v1.3`).
- **PDF pág. 8:** Registro de Atualizações **v1.3** (dezembro de 2024 — alterações em relação à v1.2).
- **PDF pág. 9:** Registro de Atualizações **v1.2** (maio de 2023 — alterações em relação à v1.1).
- **PDF pág. 12 (Livro pág. 2):** Créditos, ficha catalográfica e confirmação `3ª EDIÇÃO: DEZEMBRO DE 2024 | V1.3`.
- **PDF pág. 13 (Livro pág. 3):** Sumário oficial.

---

## 2. Como o Antigravity Deve Consultar o Livro

### Limitação técnica conhecida
O PDF possui ~179,8 MB, ultrapassando o limite de 100 MB da ferramenta `read_file` para leitura direta de binários. Além disso, o ambiente padrão pode não ter `python` ou `pdftotext` instalados.

### Procedimento recomendado no Windows (Nativo via WinRT)
Utilize `Windows.Data.Pdf.PdfDocument` via PowerShell para renderizar **apenas as páginas necessárias** como PNG temporário no diretório de scratch da conversa (`<appDataDir>\brain\<conversation-id>\scratch\`) e leia as imagens geradas com `read_file`:

```powershell
# Exemplo: renderizar a página 82 do livro (Combate) -> índice 0-based = 82 + 9 = 91 (PDF pág. 92)
$pdfPath = "e:\GitHub\kaiser-op\ordem-paranormal-rpg-v1-3-lyfxjj (1).pdf"
$outDir  = "<SCRATCH_DIR>\pdf_pages"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
$asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
})[0]
function Await($t, $r) { $asTaskGeneric.MakeGenericMethod($r).Invoke($null, @($t)).GetAwaiter().GetResult() }
function AwaitAction($t) { $asTaskAction.Invoke($null, @($t)).GetAwaiter().GetResult() }

[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.StorageFolder,Windows.Storage,ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.CreationCollisionOption,Windows.Storage,ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.FileAccessMode,Windows.Storage,ContentType=WindowsRuntime] | Out-Null
[Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime] | Out-Null
[Windows.Data.Pdf.PdfPageRenderOptions,Windows.Data.Pdf,ContentType=WindowsRuntime] | Out-Null

$file   = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($pdfPath)) ([Windows.Storage.StorageFile])
$pdf    = Await ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
$folder = Await ([Windows.Storage.StorageFolder]::GetFolderFromPathAsync($outDir)) ([Windows.Storage.StorageFolder])

$bookPages = @(82) # substitua pelos números de página do LIVRO
foreach ($bp in $bookPages) {
    $idx  = $bp + 9
    $page = $pdf.GetPage($idx)
    $out  = Await ($folder.CreateFileAsync("livro_p$bp.png", [Windows.Storage.CreationCollisionOption]::ReplaceExisting)) ([Windows.Storage.StorageFile])
    $stm  = Await ($out.OpenAsync([Windows.Storage.FileAccessMode]::ReadWrite)) ([Windows.Storage.Streams.IRandomAccessStream])
    $opts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
    $opts.DestinationWidth = 1400
    AwaitAction ($page.RenderToStreamAsync($stm, $opts))
    $stm.Dispose(); $page.Dispose()
}
```

> **Dica operacional:**
> - Sempre salve PNGs temporários fora do repositório (no diretório `scratch` da conversa), nunca dentro de `e:\GitHub\kaiser-op\`.
> - Para localizar termos pontuais que não constam no sumário, consulte primeiro o **Índice Remissivo** (págs. 314–318 do livro; PDF págs. 324–328).
> - Para confirmar ajustes específicos introduzidos na v1.2/v1.3, verifique também os **Registros de Atualizações** (PDF págs. 8–9).

---

## 3. Sumário Estruturado Oficial (v1.3)

Extraído diretamente da página 3 do livro (PDF pág. 13):

| Seção / Capítulo | Página (Livro) | Página (PDF) |
| --- | ---: | ---: |
| **Registro de Atualizações (v1.3 / v1.2)** | prelim. | 8–9 |
| **Introdução** | 6 | 16 |
| — O que é RPG | 8 | 18 |
| — Mecânica Básica | 9 | 19 |
| — Termos Importantes | 10 | 20 |
| — Começando | 11 | 21 |
| **Capítulo 1: Criação de Personagem** | 12 | 22 |
| — Passo a Passo para Criar seu Agente | 13 | 23 |
| — Conceito de Personagem | 14 | 24 |
| — Atributos | 14 | 24 |
| — Origens | 16 | 26 |
| — Classes | 22 | 32 |
| &nbsp;&nbsp;• Combatente | 24 | 34 |
| &nbsp;&nbsp;• Especialista | 28 | 38 |
| &nbsp;&nbsp;• Ocultista | 32 | 42 |
| — Toques Finais | 36 | 46 |
| **Capítulo 2: Perícias** | 38 | 48 |
| — Usando Perícias | 39 | 49 |
| — Descrição das Perícias | 41 | 51 |
| **Capítulo 3: Equipamento** | 50 | 60 |
| — Patente | 51 | 61 |
| — Capacidade de Carga | 53 | 63 |
| — Armas | 54 | 64 |
| — Proteções | 62 | 72 |
| — Equipamento Geral | 63 | 73 |
| **Capítulo 4: Regras** | 68 | 78 |
| — O Papel do Jogador | 70 | 80 |
| — Testes & Habilidades | 75 | 85 |
| — Investigação | 79 | 89 |
| — Combate | 82 | 92 |
| — Interlúdio | 92 | 102 |
| **Capítulo 5: O Outro Lado** | 94 | 104 |
| — A Membrana | 95 | 105 |
| — Entidades do Outro Lado | 98 | 108 |
| — Exposição Paranormal | 110 | 120 |
| — Sanidade | 111 | 121 |
| — Poderes Paranormais | 114 | 124 |
| — Rituais | 117 | 127 |
| &nbsp;&nbsp;• Lista de Rituais | 122 | 132 |
| — Itens Amaldiçoados | 144 | 154 |
| **Capítulo 6: O Mestre** | 152 | 162 |
| — O Papel do Mestre | 153 | 163 |
| — Preparando a Sessão / Gerador de Missões | 154–155 | 164–165 |
| — Narrando | 160 | 170 |
| — Arbitrando Regras (Aliados p. 170, Regras Opcionais p. 171) | 162 | 172 |
| **Capítulo 7: Ameaças** | 176 | 186 |
| — Construindo Combates | 177 | 187 |
| — Fichas de Ameaças | 178 | 188 |
| — Criaturas de Sangue | 182 | 192 |
| — Criaturas de Morte | 208 | 218 |
| — Criaturas de Conhecimento | 232 | 242 |
| — Criaturas de Energia | 254 | 264 |
| — Ameaças da Realidade | 282 | 292 |
| — Perigos | 290 | 300 |
| **Capítulo 8: O Mundo de Ordem Paranormal** | 294 | 304 |
| — Marcas da Realidade | 296 | 306 |
| — Organizações Paranormais | 300 | 310 |
| — A Ordem da Realidade | 305 | 315 |
| **Apêndice (Condições e Acumulando Bônus)** | 310 | 320 |
| **Índice Remissivo** | 314 | 324 |
| **Ficha de Personagem** | 319 | 329 |

---

## 4. Mapa Temático Rápido para o Kaiser-OP

Use esta tabela para localizar rapidamente o trecho normativo de cada área do sistema. Os módulos do projeto listados à direita servem apenas como ponto de comparação — **o código nunca prevalece sobre o livro**.

| Área / Tema | Onde consultar no Livro (v1.3) | Páginas (PDF) | Pontos de comparação no código |
| --- | --- | --- | --- |
| **Criação de personagens e Origens** | Cap. 1: Passo a Passo (p. 13), Conceito (p. 14), Origens (p. 16–21), Toques Finais (p. 36–37) | 23–31, 46–47 | `js/views/wizard.js`, `data/origens.json` |
| **Atributos** | Cap. 1: Atributos (p. 14–15); Registro v1.2 (PDF p. 9, Intelecto/Grau de Treinamento) | 24–25, 9 | `js/rules/ordem-v13.js`, `js/views/sheet.js` |
| **Perícias** | Cap. 2: Usando Perícias (p. 39–40), Descrição das 28 Perícias (p. 41–49) | 49–59 | `js/rules/ordem-v13.js`, `js/views/sheet.js` |
| **Classes, Trilhas, NEX e Progressão** | Cap. 1: Classes (p. 22–23), Combatente (p. 24–27), Especialista (p. 28–31), Ocultista (p. 32–35); Cap. 5: Exposição Paranormal (p. 110); Cap. 6: Mundano / Regras Opcionais (p. 171+) | 32–45, 120, 181+ | `js/rules/ordem-v13.js`, `data/habilidades.json` |
| **Inventário, Carga e Patente** | Cap. 3: Patente, Prestígio, Crédito e Limite por Categoria (p. 51–52), Capacidade de Carga e Sobrecarga (p. 53) | 61–63 | `js/rules/ordem-v13.js`, `js/tabs/inventario.js` |
| **Equipamentos, Armas e Proteções** | Cap. 3: Armas e Modificações (p. 54–61), Proteções (p. 62), Equipamento Geral (p. 63–67); Registro v1.3 (PDF p. 8, Tabela 3.10) | 64–77, 8 | `data/itens.json`, `data/melhorias.json`, `js/rules/melhorias.js` |
| **Itens Amaldiçoados e Maldições** | Cap. 5: Itens Amaldiçoados (p. 144–151); Registro v1.3 (PDF p. 8, Punhos Enraivecidos) | 154–161, 8 | `data/itens.json`, `data/melhorias.json`, `js/rules/melhorias.js` |
| **Combate, Ataques, Crítico e Manobras** | Cap. 4: Combate (p. 82–91), Ações (p. 84–87), Ataques e Alcance (p. 85–87); Registro v1.2 (PDF p. 9) | 92–101, 9 | `js/tabs/combate.js`, `js/services/dice.js` |
| **Defesa, Bloqueio, Esquiva e Resistências** | Cap. 1: Toques Finais (p. 36); Cap. 4: Reações Especiais de Defesa — Bloqueio, Esquiva, Contra-Ataque (p. 88) e Dano/Resistências (p. 87–89) | 46, 97–99 | `js/rules/ordem-v13.js`, `js/views/sheet.js` |
| **Condições e Acúmulo de Bônus** | Apêndice: Condições (p. 310–311), Acumulando Bônus e Arredondamento (p. 312); Registros v1.2/v1.3 (PDF p. 8–9) | 320–322, 8–9 | `js/rules/ordem-v13.js`, `js/views/sheet.js` |
| **Habilidades e Poderes Paranormais** | Cap. 1: Poderes de Classe e Trilhas (p. 24–35); Cap. 4: Testes & Habilidades (p. 75–78); Cap. 5: Poderes Paranormais e Afinidade (p. 110, 114–116) | 34–45, 85–88, 120, 124–126 | `data/habilidades.json`, `js/tabs/habilidades.js` |
| **Rituais e Custo do Paranormal** | Cap. 5: Rituais — Círculos, Conjuração, DT, Custo do Paranormal (p. 117–121), Lista de Rituais (p. 122–143); Registros v1.2/v1.3 (PDF p. 8–9) | 127–153, 8–9 | `data/rituais.json`, `js/tabs/rituais.js`, `js/rules/ordem-v13.js` |
| **Sanidade, Perturbado e Enlouquecendo** | Cap. 5: Sanidade (p. 111–113); Apêndice: Enlouquecendo e Perturbado (p. 310–311); Registro v1.3 (PDF p. 8) | 121–123, 320–321, 8 | `js/rules/ordem-v13.js`, `js/views/sheet.js` |
| **Morte, Ferimentos e Sobrevivência** | Cap. 4: Ferimentos & Morte, Perda de Vida (p. 88–89), Interlúdio/Recuperação (p. 92–93); Apêndice: Morrendo/Sangrando/Asfixiado (p. 310–311); Registro v1.3 (PDF p. 8) | 98–99, 102–103, 320–321, 8 | `js/rules/ordem-v13.js`, `js/views/sheet.js` |
| **Cálculos, Rolagens e Testes** | Introdução: Mecânica Básica (p. 9); Cap. 4: Testes & Habilidades (p. 75–78); Apêndice: Acumulando Bônus e Arredondamento (p. 312) | 19, 85–88, 322 | `js/services/dice.js`, `js/rules/ordem-v13.js` |
| **Ameaças, Perigos e Regras Opcionais** | Cap. 6: Arbitrando Regras / Regras Opcionais (p. 162–175); Cap. 7: Ameaças e Perigos (p. 176–293) | 172–185, 186–303 | *(Roadmap futuro)* |

---

## 5. Protocolo para Divergências e Ambiguidades

### Quando o código atual divergir do livro v1.3
1. Não assumir que o código atual está certo nem corrigi-lo fora do escopo autorizado.
2. Registrar explicitamente:
   - **Regra no livro v1.3** (capítulo, seção, página do livro e página do PDF);
   - **Comportamento atual no código** (arquivo e linhas);
   - **Impacto da divergência** (cálculo, validação, catálogo ou UI).
3. Aguardar autorização antes de alterar o comportamento do sistema.

### Quando uma regra do livro for ambígua
1. Apresentar o contexto relevante (em resumo próprio ou citação breve e pontual, sem reproduzir extensos trechos).
2. Informar exatamente a **página do livro**, a **página do PDF** e a **seção**.
3. Explicar claramente quais interpretações são possíveis e por quê.
4. **Nunca escolher uma interpretação silenciosamente.**
5. Solicitar decisão do usuário antes de implementar qualquer lógica afetada.
