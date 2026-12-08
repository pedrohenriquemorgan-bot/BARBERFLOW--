# Flow.IA e Financeiro Avançado — plano de implementação

Status: especificação inicial aprovada pelo proprietário do produto. Nenhuma migration foi aplicada a banco remoto.

## Decisões de produto

- O Flow.IA é um agente completo integrado à gestão do BarberFlow.
- Terá uma central exclusiva e um botão flutuante disponível nas telas autenticadas.
- As duas interfaces compartilham conversas, contexto e histórico.
- O contexto inclui a barbearia ativa, a tela atual e os dados que o usuário tem permissão para consultar.
- O agente poderá consultar, analisar, recomendar, preparar e executar operações permitidas.
- Operações com impacto em dados exigem prévia visualização e confirmação explícita.
- O agente também poderá gerar alertas proativos a partir de indicadores e eventos da gestão.
- O financeiro será ampliado para um módulo de gestão empresarial, sem confundir faturamento, recebimento, resultado contábil/gerencial e saldo de caixa.

## Situação encontrada no código atual

- Existe uma tela `src/features/finance/FinancePage.tsx` com resumo mensal, recebimentos pendentes, registro de pagamentos e registro/listagem de despesas.
- A migration `20260101000014_finance.sql` já define transações financeiras, formas de pagamento, despesas, estornos, regras e lançamentos de comissão e funções de relatório.
- O aplicativo usa React, TypeScript, React Router, TanStack Query e Supabase.
- A navegação autenticada está em `src/shared/layout/AppLayout.tsx`; as rotas estão em `src/app/App.tsx`.
- Não foi encontrada infraestrutura de IA, histórico de conversas do agente, ferramentas autorizadas, nem worker de alertas proativos.
- O módulo financeiro atual é uma base operacional, não um ERP completo.

## Arquitetura do Flow.IA

### Interfaces
1. `FlowAssistantProvider`: mantém barbearia ativa, conversa selecionada, contexto da rota e estado compartilhado.
2. `FlowFloatingAssistant`: botão flutuante e painel compacto em todas as rotas autenticadas.
3. `FlowWorkspacePage`: central de IA com histórico, conversa, sugestões, análises e ações pendentes.
4. O estado da conversa será persistido no banco; não dependerá apenas de estado local do navegador.

### Backend e segurança
1. Edge Function dedicada para receber mensagens e orquestrar o agente.
2. Chave do provedor de IA somente em secret do Supabase; nunca no bundle React.
3. Ferramentas allowlisted por domínio (financeiro, agenda, profissionais, clientes, catálogo/estoque e relatórios); sem SQL arbitrário.
4. Cada ferramenta valida identidade, barbearia ativa, papel e permissão no servidor e usa funções/RLS já existentes sempre que possível.
5. Toda operação de escrita gera uma proposta estruturada com resumo, valores e entidade afetada.
6. A execução exige confirmação explícita vinculada ao usuário, barbearia, ferramenta e payload; propostas expiradas ou alteradas não podem ser executadas.
7. Conversas, mensagens, chamadas de ferramenta e execuções são isoladas por barbearia e protegidas por RLS.
8. Limites de uso por barbearia, contagem de tokens/custos, rate limit e logs sem exposição de dados sensíveis.
9. O modelo nunca recebe credenciais nem decide permissões. A autorização é responsabilidade do backend.
10. O monitoramento proativo será baseado em regras/consultas determinísticas e alertas; a IA explica os alertas, não inventa eventos nem executa ações silenciosas.

### Ferramentas iniciais
- Consultar resumo e indicadores financeiros.
- Consultar contas a pagar/receber e vencimentos.
- Consultar fluxo de caixa e demonstrativos.
- Consultar agenda, disponibilidade e ocupação.
- Consultar desempenho de profissionais e comissões.
- Consultar clientes, frequência e histórico permitido.
- Consultar catálogo, vendas e estoque (quando o módulo de estoque existir).
- Preparar lançamento financeiro, despesa, conta ou alteração de agendamento.
- Executar propostas aprovadas e registrar auditoria.

## Financeiro avançado

### Domínios
1. Painel executivo: saldo por caixa/conta, entradas, saídas, resultado, vencimentos, inadimplência e comparativos.
2. Plano de contas e categorias: receitas, despesas, custos fixos/variáveis, grupos e centros de custo.
3. Contas a pagar: fornecedor, competência, vencimento, recorrência, parcelas, anexos, status, pagamento parcial e total.
4. Contas a receber: origem, cliente, vencimento, parcelas, recebimento parcial/total, atraso e baixa.
5. Fluxo de caixa: previsto e realizado, por data de caixa, conta e forma de pagamento.
6. Contas financeiras: caixa físico e contas bancárias/caixas digitais, transferências e conciliação.
7. Despesas: categorias, fornecedores, rateio, recorrência, comprovantes e trilha de auditoria.
8. Receitas: serviços, produtos, outras receitas, descontos, estornos e taxas de pagamento.
9. Comissões: regras individuais, por serviço/produto, base de cálculo explícita, valores gerados, pendentes, pagos e estornados.
10. DRE gerencial: regime de competência separado do fluxo de caixa, com fórmulas documentadas.
11. Orçamento e metas: metas por período/categoria/profissional e realizado versus planejado.
12. Relatórios: comparativos, rentabilidade, ticket médio, margem, custos, exportação e filtros por período.
13. Auditoria: autor, horário, origem, alterações, estornos e vínculos entre lançamentos.

### Regras de integridade
- Valores monetários em numeric/decimal no banco; nunca usar float para cálculos financeiros.
- Lançamentos financeiros não são apagados para corrigir histórico: usar estorno/anulação rastreável.
- Uma baixa de conta a pagar/receber gera movimentação de caixa vinculada, sem duplicar receita/despesa.
- Transferência entre contas não é receita nem despesa.
- Relatórios devem diferenciar competência, caixa, faturamento, recebido, lucro gerencial e saldo disponível.
- Toda entidade financeira pertence a uma barbearia; FKs compostas, RLS e funções seguras impedem acesso cruzado.
- Fuso horário vem da barbearia, sem assumir fuso global.

## Etapas de entrega

### Etapa 1 — fundação e desenho do domínio
- Confirmar entidades existentes e evitar duplicação de transações.
- Definir modelo de contas, categorias, fornecedores, contas a pagar/receber e movimentos de caixa.
- Definir permissões por papel e testes de isolamento multi-tenant.
- Preparar migrations e testes pgTAP; não aplicar no Supabase remoto sem aprovação separada.

### Etapa 2 — financeiro
- Implementar navegação por seções, filtros e painel executivo.
- Implementar contas, categorias, pagar/receber, caixa, recorrências e conciliação.
- Implementar DRE gerencial, metas e relatórios.
- Validar cálculos com testes SQL e cenários de pagamentos parciais, estornos e transferências.

### Etapa 3 — Flow.IA básico seguro
- Implementar persistência de conversas e mensagens.
- Implementar central e botão flutuante com contexto compartilhado.
- Integrar Edge Function e provedor de IA por secrets.
- Começar com ferramentas somente de leitura.

### Etapa 4 — ações e autonomia controlada
- Adicionar propostas de ação, tela de revisão e confirmação.
- Adicionar execução de ferramentas allowlisted e auditoria.
- Adicionar limites de uso, custo e rate limiting.

### Etapa 5 — monitoramento proativo
- Regras determinísticas para alertas financeiros e operacionais.
- Agendamento/worker seguro e preferências de notificação.
- IA resume e explica alertas com dados rastreáveis.

## Fora de escopo nesta primeira implementação

- Não conectar nem ativar provedor de pagamento real nesta etapa.
- Não criar ou armazenar credenciais de provedor de IA no frontend.
- Não permitir que o agente execute SQL arbitrário ou faça escritas sem confirmação.
- Não aplicar migrations, alterar dados ou configurar secrets no projeto Supabase de produção sem autorização explícita.
- Não mesclar a PR de auditoria nem esta branch automaticamente.

## Critérios mínimos de aceite

- Uma conversa iniciada no botão flutuante continua na central e vice-versa.
- Trocar a barbearia ativa nunca mistura conversas nem dados.
- Profissionais não recebem permissões do proprietário por meio do agente.
- Toda leitura e escrita respeita as mesmas regras de autorização do aplicativo.
- Ações de escrita mostram prévia e exigem confirmação.
- Repetir uma confirmação não duplica lançamentos.
- Relatórios conciliam com os lançamentos subjacentes e distinguem caixa de competência.
- Testes cobrem isolamento entre barbearias, permissões, estornos, pagamentos parciais e idempotência.


## Progresso de implementação

### Concluído nesta primeira entrega de código
- Criada a migration `20260101000025_advanced_finance_foundation.sql`.
- Criadas estruturas isoladas por barbearia para contas financeiras, categorias, fornecedores, contas a pagar, contas a receber e livro-caixa.
- Criado caixa principal automaticamente para novas barbearias e backfill para barbearias já existentes.
- Ativada RLS nas novas tabelas; leitura limitada ao proprietário da barbearia.
- Escritas diretas pela API permanecem revogadas. As próximas etapas devem expor operações por RPCs validadas, sem grants genéricos de INSERT/UPDATE.
- Criado teste pgTAP `09_advanced_finance_foundation.test.sql` para criação do caixa padrão, bloqueio de escrita direta e isolamento entre barbearias.

### Ainda não implementado
- RPCs para cadastrar/editar contas, categorias, fornecedores, pagar/receber e transferir valores.
- Integração do livro-caixa com os lançamentos legados de pagamentos e despesas.
- Interface do novo financeiro e relatórios de caixa/competência.
- Infraestrutura, interface e Edge Function do Flow.IA.
- Execução dos testes em CI; a migration ainda não foi aplicada a nenhum banco remoto.


### Etapa 1B — operações financeiras seguras implementadas no código
- RPCs SECURITY DEFINER com `search_path = ''` para criar contas, categorias, fornecedores, contas a pagar e contas a receber.
- Baixa parcial/total de contas a pagar e recebimento parcial/total de contas a receber, atualizando o título e o livro-caixa na mesma transação.
- Transferência entre contas registrada em duas pernas vinculadas, sem classificar transferência como receita/despesa.
- Lançamento manual de receitas/despesas no livro-caixa.
- Estorno compensatório para lançamentos manuais, mantendo o original imutável e impedindo estorno duplicado.
- Chaves de idempotência nos movimentos para evitar duplicação em tentativas repetidas.
- Teste pgTAP adicional para operações, pagamentos parciais, idempotência, transferência, estorno e bloqueio entre barbearias.
- CI ampliada para executar também em PRs cuja base seja a branch de auditoria.

### Limitações desta entrega
- Ainda não existe interface para estas RPCs; a etapa seguinte é conectar a UI financeira.
- A integração automática do livro-caixa com os pagamentos de agendamentos e despesas legadas ainda precisa ser desenhada para não duplicar receita.
- Estorno de movimento originado de baixa de título e reversão de transferência ainda não está liberado; esses casos exigem reversão coordenada do título/duas pernas.
- Não executar migrations remotamente até CI e revisão do SQL passarem.


### Etapa 2A — primeira interface do financeiro
- Criado o painel executivo com cartões de entradas recebidas, saídas realizadas, saldo nas contas e contas a pagar.
- Visão por conta com saldo inicial e movimentos conhecidos.
- Listas de movimentações recentes, contas a pagar e valores a receber.
- Indicadores e textos separam saldo de caixa de lucro; lucro não é calculado a partir de entradas/saídas de caixa.
- Painel integrado à rota existente `/financeiro`, mantendo os recursos legados de pagamentos de agendamentos e despesas.
- A UI informa quando as migrations do financeiro avançado ainda não estão disponíveis no ambiente conectado.
- TypeScript e build de produção aprovados no CI da interface.

### Observação técnica
Os agregados executivos atuais são calculados no cliente a partir dos movimentos retornados pela API e precisam ser substituídos por uma RPC agregadora paginada/segura antes de uso com alto volume de lançamentos. A integração com transações e despesas legadas também segue pendente; portanto, estes indicadores não representam ainda o DRE consolidado.


### Etapa 2B — agregação executiva no banco
- Criada a RPC `financial_dashboard_summary`, com autorização do proprietário e validação da assinatura operacional.
- Somas de entradas/saídas e saldos consolidados são calculados no PostgreSQL, sem depender do limite de linhas do endpoint REST.
- A RPC retorna os saldos por conta e totais de contas a pagar/receber.
- A tela consulta apenas seis movimentações para a lista recente; os totais vêm da agregação no banco.
- Validação adicional do cliente vinculado a contas a receber para impedir referência a cliente de outra barbearia.


### Etapa 2C — telas operacionais do financeiro
- Nova área de operações integrada à página existente `/financeiro`, com navegação por abas.
- Cadastro de contas (caixa, banco e carteira digital) com saldo inicial.
- Cadastro de categorias de receita/despesa e fornecedores.
- Cadastro de contas a pagar e valores a receber, com datas de competência e vencimento.
- Baixa parcial ou total de contas a pagar e recebíveis diretamente pela lista.
- Lançamentos manuais de entrada/saída e transferências entre contas.
- Histórico recente de movimentações.
- Todas as gravações chamam as RPCs validadas; a interface não grava diretamente nas tabelas financeiras.
- CI acionada para a nova branch; a validação do commit atual está em execução.


### Etapa 2D — DRE e fluxo de caixa
- RPC `financial_dre_summary`: resultado por competência, com receitas, estornos, despesas e comissões.
- RPC `financial_cashflow_summary`: entradas e saídas efetivamente movimentadas, excluindo transferências internas e títulos ainda não liquidados.
- Períodos usam datas locais da barbearia e intervalo com fim exclusivo.
- Interface com filtros de período, indicadores de DRE e fluxo líquido.
- Testes pgTAP para cálculo por competência, separação entre títulos em aberto e caixa realizado e rejeição de períodos inválidos.
- A DRE mantém a separação entre receita, estorno, despesas e comissões; o fluxo de caixa não é apresentado como lucro.


### Etapa 2E — metas e rentabilidade
- Tabela `financial_goals` com metas mensais de receita, limite de despesas e lucro.
- RPC `financial_save_goal` com autorização de proprietário, validação e upsert idempotente por tipo/mês.
- Interface para cadastrar e consultar histórico de metas.
- RPC `financial_profitability_by_professional` com receita recebida, comissões e contribuição por profissional.
- Interface de relatório por período; contribuição não é apresentada como lucro líquido.
- As migrations 29 e 30 ainda precisam passar pela CI antes de qualquer aplicação em ambiente remoto.


### Etapa 3A — primeira versão funcional do Flow.IA (somente leitura)
- Migration 31 cria conversas e mensagens privadas por usuário e barbearia, com RLS de proprietário.
- Edge Function `flow-ai` valida JWT, vínculo ativo de proprietário, aplica limite de chamadas e mantém a chave do provedor exclusivamente no servidor.
- O contexto enviado ao modelo contém apenas agregados autorizados do painel financeiro, DRE e fluxo de caixa do mês atual.
- Interface persistente no layout autenticado, acesso pela navegação e botão flutuante; troca de barbearia limpa o contexto local.
- O assistente não possui ferramentas de escrita e recebe instruções explícitas para não afirmar que executou operações.
- Requer configurar o segredo `OPENAI_API_KEY` no ambiente Supabase e publicar a Edge Function para uso real. Não inserir a chave no frontend ou no repositório.
- Histórico é persistido no banco; a interface atual mantém a conversa durante a navegação na sessão, mas ainda não oferece seletor para reabrir conversas antigas após recarregar a página.
