# Oliver Agents

O Oliver organiza o trabalho na CLI que você já usa. Ele planeja a tarefa, chama os especialistas necessários e confere os resultados. Veja um exemplo no [mapa do Oliver](Oliver.canvas). Para abri-lo, copie o arquivo para um cofre do Obsidian.

## Instale com um comando

Na pasta do instalador `oliver.mjs`, execute no PowerShell ou CMD

```sh
node oliver.mjs
```

Escolha **Codex**, **OpenCode 2** ou **Claude Code**. O Oliver instala automaticamente os dez especialistas. Para escolher as integrações opcionais, pressione Enter para manter a sugestão ou digite os números separados por vírgulas. Revise o resumo e confirme. O Oliver vira o agente padrão para os projetos desse usuário na CLI escolhida. Abra uma nova sessão na CLI e descreva sua tarefa.

Tenha Node.js 22.20 ou superior com npm e npx, acesso à rede e a CLI autenticada. O instalador usa Graphify. Se ele ainda não estiver disponível, tenha uv, pipx ou Python com pip. O download de skills pode exigir Git. Para usar o arquivo deste repositório depois do build, execute `node dist/oliver.mjs`.

Se recebeu o pacote local, o mesmo menu abre com `npx --yes --package=./oliver-agents-0.2.1.tgz oliver`. A distribuição é local. O comando não precisa de uma publicação do Oliver no npm.

### Primeiro acesso

- **Codex** — em `/hooks`, revise as três verificações do Oliver. Elas conferem o ambiente, a delegação e o modelo iniciado.
- **Context7** — se selecionado, o instalador configura a integração. Com sua autorização, tenta abrir o login no Codex ou OpenCode. No Claude Code, abra `/mcp` e escolha Context7 e Authenticate. Confira a conexão na CLI antes de consultar documentação.
- **Interface** — o Oliver usa `frontend-design` e `web-design-guidelines`. Informe o nome de uma skill adicional já instalada ou deixe o campo vazio. [Ponytail](https://github.com/dietrichgebert/ponytail) ajuda a simplificar o código. [Playwright](https://github.com/microsoft/playwright) instala um executor isolado e o Chromium para testar e depurar páginas. Prefira os testes do próprio projeto quando existirem.

## Ajustes opcionais

A pasta `~` é a sua pasta de usuário. Edite `~/.oliver/<cli>/config.json`, substituindo `<cli>` por `codex`, `opencode` ou `claude`. Para mudar as escolhas, também pode repetir o menu.

| Campo | Como funciona |
| --- | --- |
| `context7`, `ponytail`, `playwright` | Use `true` para ativar ou `false` para dispensar a integração. |
| `frontendSkill` | Nome de uma skill de interface já instalada. Use `""` para remover a seleção. |
| `permissions` | `routine` permite ações rotineiras no escopo. `ask` pede confirmação também nessas ações. |
| `git` | `local` orienta commits pequenos após os testes. `ask` pede autorização por commit. `off` desativa commits. |
| `remote` | `ask` exige autorização explícita para o destino e as alterações. `never` proíbe escritas remotas. |

As regras de Git, testes e permissões orientam os agentes. A CLI e a organização mantêm seus próprios controles. Autenticação, conexões sensíveis e ações invasivas exigem aprovação. Para cada bug, o especialista deve reproduzir a falha em um teste, corrigir, repetir o teste e a suíte e manter a regressão no projeto.

Depois de mudar integrações ou vínculos fixos, repita `node oliver.mjs install codex` com a CLI correta. O instalador salva a primeira cópia de arquivos alterados em `.oliver.bak`. Ao atualizar uma instalação antiga, o Oliver restaura os especialistas que faltavam e remove a configuração `agents`. Desmarcar uma integração preserva os programas e dados já instalados.

## Modelos e custos

Use `node oliver.mjs models codex` para listar os IDs detectados ou configurados. O Codex fornece um cache, o OpenCode lista modelos dos provedores e o Claude Code fornece configurações e variáveis de ambiente. Confirme a disponibilidade na conta. Para consultar também o catálogo da [Anthropic](https://platform.claude.com/docs/en/api/models/list) ou da [OpenAI](https://developers.openai.com/api/reference/resources/models/methods/list), use `models claude --provider` ou `models codex --provider`. A consulta pede autorização para enviar a chave de ambiente ao provedor. Os resultados podem incluir modelos incompatíveis com a CLI e ficam fora da seleção automática.

Crie ou edite `~/.oliver/models.json`. Use IDs exatos da sua conta. O exemplo mostra o formato.

```json
{
  "codex": [{"id": "gpt-6.3-astra", "tier": "strong", "roles": ["planner"]}],
  "opencode": [{"id": "opencode/big-pickle", "tier": "light", "free": true}],
  "claude": [{"id": "claude-sonnet-4-6", "tier": "medium"}]
}
```

O campo `tier` substitui a classificação sugerida. Informe-o para IDs sem classificação. `roles` fixa o modelo de um ou mais especialistas. O Oliver prefere `strong` para planejamento e tarefas pesadas, `medium` para rotina e `light` para ações simples. Ele aceita modelos gratuitos e usa a melhor alternativa disponível quando falta o nível desejado.

**Modelo leve em tarefa pesada** — o Oliver avisa sobre o risco de erros e pede autorização. Isso também vale se um modelo reconhecido como leve receber o nível forte. Revise a etapa e, se concordar, use o comando indicado pelo Oliver na raiz do projeto. Enter recusa. A autorização vale para o projeto e o registro exato da etapa. Mudanças exigem nova confirmação.

O Oliver pede aos especialistas que registrem os tokens de entrada e saída informados pela CLI. Para comparar 300 de entrada e 100 de saída com uma execução de 500, use `node oliver.mjs tokens 300 100 500`. O resultado é 400 tokens e variação de −20%. A comparação depende de contagens reais de tarefas equivalentes.

<details>
<summary>Diagnóstico, retomada e desenvolvimento</summary>

O instalador guarda uma cópia executável em `~/.oliver/<cli>/oliver.mjs`. O diagnóstico `node oliver.mjs doctor codex` verifica o executável, os perfis, os hooks e os requisitos escolhidos. Para reparar, repita a instalação com o arquivo confiável. Os comandos `oliver` abaixo pressupõem uma instalação global. Se estiver usando o arquivo avulso, substitua `oliver` por `node "caminho/oliver.mjs"`.

O Codex usa `UserPromptSubmit`, `PreToolUse` e `SubagentStart`. O Claude Code usa os dois primeiros e requer vínculos fixos ou aliases com IDs exatos em `ANTHROPIC_DEFAULT_<ALIAS>_MODEL`. O OpenCode verifica o perfil ou o modelo herdado por plugin. A proteção depende de a CLI carregar e autorizar essas integrações.

### Retomada

Na raiz do projeto, `oliver doctor <cli>` lê o cabeçalho de `.oliver/progress.md` e sugere como retomar a etapa registrada. Oliver mantém as notas e as evidências abaixo do cabeçalho. Por exemplo, quando um modelo esgota a cota, o arquivo pode começar assim.

```toml
+++
cli = "codex"
agent = "oliver-developer"
status = "quota"
tier = "strong"
model = "gpt-6.3-astra"
task_id = "fix-mobile-button-01"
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

### Desenvolvimento e distribuição local

Os papéis e as instruções ficam em `src/agents.ts`. A classificação e a seleção de modelos ficam em `src/routing.ts`. Após instalar as dependências, verifique o TypeScript, rode os testes e gere o pacote local.

```sh
bun run check
bun test
npm pack
```

O comando `npm pack` executa a compilação com Bun. Para testar o executável sem instalação global, use `bun run build` e `node dist/oliver.mjs --help`.

</details>
