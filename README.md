# Oliver Agents

Oliver coordena dez especialistas no Codex, OpenCode 2 e Claude Code. Ele planeja o trabalho, distribui tarefas por modelo e registra o progresso para retomar uma etapa interrompida. O comando `oliver doctor` verifica os agentes e as integrações obrigatórias antes de começar.

## Instalação

O pacote ainda não foi publicado no npm. Para instalar a partir deste repositório, tenha Git, Bun, Node.js 22.20 ou superior com npm e npx, acesso à rede e a CLI escolhida já autenticada. Para instalar o Graphify, tenha uv ou Python com pip.

**A instalação altera o perfil do usuário e vale para todos os projetos da CLI escolhida.** Use `codex`, `opencode` ou `claude` nos dois últimos comandos.

```sh
git clone https://github.com/gsv-r/oliver-agents.git
cd oliver-agents
bun install --frozen-lockfile
npm pack
bun add -g ./oliver-agents-0.1.0.tgz
oliver install codex
oliver doctor codex
```

Para instalar com npm, substitua a linha `bun add -g` por `npm install -g ./oliver-agents-0.1.0.tgz`. Para configurar outra CLI, repita apenas a instalação do perfil e o diagnóstico.

### Instalação em um comando com o pacote pronto

Se você já tem o arquivo `.tgz`, execute na pasta dele o comando abaixo. Ele configura o perfil sem adicionar um comando global ao terminal.

```sh
npx --yes --package=./oliver-agents-0.1.0.tgz oliver install codex
```

### O que muda no perfil

O Oliver instala Planner, Architect, Breaker, Developer, Documentor, Performance, Privacy, Reviewer, Security e Tester. As integrações obrigatórias são Superpowers, Graphify, Context7 MCP, frontend-design, web-design-guidelines, agentic-eval e code-security.

O instalador baixa os requisitos ausentes, copia o executável para `~/.oliver/<cli>/oliver.mjs`, configura os agentes e executa o diagnóstico. Antes de substituir arquivos existentes, o Oliver guarda a primeira versão com o sufixo `.oliver.bak`. Para reparar ausências, repita `install` e verifique novamente com `doctor`. Se a primeira instalação falhar ao baixar requisitos, o Oliver não assume o papel principal.

O `doctor` confere a cópia instalada com o SHA-256 salvo em `oliver.mjs.sha256`. Quando executado a partir do pacote, também compara o conteúdo com o executável do pacote. Se aparecer `Oliver runtime`, repita a instalação da CLI afetada a partir de uma cópia confiável do pacote. Isso também vale para instalações antigas sem o arquivo de verificação.

O instalador configura o [OAuth do Context7](https://context7.com/docs/howto/oauth). Conclua a autorização no navegador pela CLI escolhida.

| CLI | Como confirmar o acesso |
| --- | --- |
| [Codex](https://context7.com/guides/codex-mcp-setup) | Se aparecer `Context7 login required`, execute `codex mcp login context7` e depois `oliver doctor codex`. Se aparecer `unverified`, confira `codex mcp list`. |
| [OpenCode 2](https://opencode.ai/docs/mcp-servers/) | Abra `/mcps`, selecione `context7` e autentique. No OpenCode 2.6.1, a lista pode aparecer vazia durante a inicialização. Confira novamente na mesma sessão. |
| [Claude Code](https://context7.com/docs/howto/oauth) | Abra `/mcp`, selecione `context7` e escolha `Authenticate`. |

Na instalação e no diagnóstico manual, o Oliver consulta o estado do OAuth informado pelo Codex. O bloqueio automático a cada tarefa verifica a configuração local. Antes de consultar documentação, confirme que o servidor MCP responde na sessão atual.

O Codex recebe as instruções globais em `AGENTS.md` ou `AGENTS.override.md`. Para atualizar uma instalação anterior, execute `oliver install codex` com o pacote atualizado. Abra uma nova sessão no projeto e revise os três [hooks do Codex](https://developers.openai.com/codex/hooks) em `/hooks`. Autorize os comandos do Oliver antes de enviar a primeira tarefa.

| Evento no Codex | Verificação do Oliver |
| --- | --- |
| `UserPromptSubmit` | Executa o diagnóstico e bloqueia a tarefa se faltar algum requisito. |
| `PreToolUse` | Impede a criação do especialista se a etapa estiver pausada ou a chamada divergir da atribuição. |
| `SubagentStart` | Confere o modelo informado pelo Codex no início da execução. Se a confirmação falhar, orienta o especialista a parar e avisar Oliver. |

O [Claude Code](https://code.claude.com/docs/en/hooks) usa `UserPromptSubmit` e `PreToolUse`. O [OpenCode](https://opencode.ai/docs/build/plugins/server) usa um plugin de sessão. O diagnóstico verifica os arquivos no disco. A execução automática depende de a CLI carregar e permitir a integração. Regras locais ou da organização podem ter precedência.

Se o OpenCode 2.6.1 mostrar `UnexpectedStatus: 500` logo ao enviar uma tarefa, rode `oliver doctor opencode`. A CLI pode ocultar o motivo do bloqueio. Se o diagnóstico apontar uma skill ausente, rode `oliver install opencode` e abra uma nova sessão.

## Modelos por especialista

O Oliver consulta o cache do Codex, `opencode models` ou as variáveis de ambiente e configurações do Claude Code. Para fixar um modelo por especialista, inclua `roles` em `~/.oliver/models.json`. Use apenas IDs disponíveis na sua conta. Os exemplos abaixo são independentes.

```json
{
  "codex": [{"id":"gpt-6.3-astra","roles":["planner","architect"]}],
  "claude": [{"id":"claude-opus-4-6","roles":["planner"]}],
  "opencode": [{"id":"openai/gpt-6.3-astra","roles":["planner"]}]
}
```

Use `strong` para planejamento e tarefas complexas, `medium` para trabalho rotineiro e `light` para tarefas simples. A configuração manual pode classificar um modelo desconhecido ou reduzir o nível de um modelo conhecido. O diagnóstico reserva os modelos gratuitos identificados do OpenCode para trabalho simples. Oliver deve pausar se a CLI não permitir fixar e confirmar o modelo.

Para um modelo desconhecido, informe também `"tier":"strong"`, `"tier":"medium"` ou `"tier":"light"` e marque `"free":true` se for gratuito. Cada especialista pode ter um único vínculo. Para alterá-lo ou removê-lo, edite `roles`, execute novamente `oliver install <cli>` e abra outra sessão. O `doctor` identifica perfis desatualizados. A configuração local não comprova acesso ao provedor.

Antes de iniciar cada especialista, Oliver registra o agente e o modelo no projeto. O controle compara a chamada com a etapa ativa, o nível exigido e as cotas registradas.

- No [Codex](https://developers.openai.com/codex/subagents), a chamada deve incluir o ID do modelo quando o especialista não tiver vínculo fixo.
- No [Claude Code](https://code.claude.com/docs/en/sub-agents), o hook recusa a substituição de um vínculo fixo. Sem vínculo, use um alias com ID exato definido em `ANTHROPIC_DEFAULT_<ALIAS>_MODEL`. Se `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1`, o modelo global indicado em `CLAUDE_CODE_SUBAGENT_MODEL` precisa corresponder à atribuição.
- No [OpenCode 2](https://opencode.ai/docs/agents/), o plugin verifica o modelo do perfil ou o da sessão quando houver herança. A ferramenta `subagent` só pode especificar o mesmo par `provedor/modelo`.

As verificações cobrem o início da tarefa. Elas não detectam trocas internas do provedor durante a execução.

## Retomada

Na raiz do projeto, `oliver doctor <cli>` lê o cabeçalho de `.oliver/progress.md` e sugere como retomar a etapa registrada. Oliver mantém as notas e as evidências abaixo do cabeçalho. Por exemplo, quando um modelo esgota a cota, o arquivo pode começar assim.

```toml
+++
cli = "codex"
agent = "oliver-developer"
status = "quota"
tier = "strong"
model = "gpt-6.3-astra"
exhausted = ["gpt-6.3-astra"]
+++
```

| Resultado do diagnóstico | O que Oliver deve fazer |
| --- | --- |
| `resume` | Conferir as evidências e manter o modelo da etapa ativa. |
| `reassign` | Confirmar o substituto na CLI, registrar a troca e só então delegar. |
| `pause` | Aguardar um modelo capaz ou resolver o bloqueio registrado. |
| `review` | Conferir as notas antigas ou corrigir o cabeçalho antes de retomar. |

O diagnóstico normal é somente leitura. Ele combina `exhausted` com os IDs separados por vírgulas de `OLIVER_EXHAUSTED` e ignora registros concluídos ou de outra CLI. Um especialista com modelo fixo aguarda a volta da cota. Uma pausa manual exige revisão.

Quando a CLI confirma que a cota acabou, Oliver salva o último passo verificado e executa `oliver doctor <cli> --quota <agente> <modelo-atual>`. Se houver um substituto, Oliver verifica o acesso, a capacidade e a possibilidade de fixá-lo na CLI. Só depois executa `oliver doctor <cli> --resume <agente> <modelo-atual> <modelo-confirmado>` e delega o trabalho pendente.

Os dois modos de escrita exigem que o agente e o modelo atual coincidam com o registro. Eles atualizam o cabeçalho TOML e preservam as notas abaixo dele. O modo `--resume` retira o ID confirmado da lista local de esgotados. Para reutilizar um ID dessa lista, Oliver precisa de confirmação explícita de que a cota voltou. Uma exclusão em `OLIVER_EXHAUSTED` continua valendo.

Se faltar um substituto, a etapa fica em `quota`. Oliver reavalia o registro na próxima interação ou sessão. Não há monitoramento em segundo plano. Se a própria sessão acabar antes de registrar a falha, a retomada depende do último ponto salvo.

A CLI controla o isolamento entre agentes e a fixação de modelos. O registro depende de Oliver salvar a etapa antes da interrupção. A recomendação automática cobre a etapa do cabeçalho. Oliver confere as tarefas paralelas nas notas.

## Desenvolvimento e distribuição local

Os papéis e as instruções ficam em `src/agents.ts`. A classificação e a seleção de modelos ficam em `src/routing.ts`. Após instalar as dependências, verifique o TypeScript, rode os testes e gere o pacote local.

```sh
bun run check
bun test
npm pack
```

O comando `npm pack` executa a compilação com Bun. Para testar o executável sem instalação global, use `bun run build` e `node dist/oliver.mjs --help`.
