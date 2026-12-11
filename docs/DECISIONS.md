# BarberFlow — Registro técnico de decisões (implementação)

Origem: autonomia técnica concedida pelo proprietário (mensagem "Início do desenvolvimento real").
Estas decisões são **técnicas** e reversíveis. Decisões de negócio abertas ficam em "Provisórias".

## Confirmadas pelo proprietário
- Stack: React + TypeScript, Tailwind, Supabase (PostgreSQL, Auth, RLS, Storage), Vercel, GitHub Codespaces.
- Estados de agendamento: 7 (`pending`, `confirmed`, `rejected`, `cancelled`, `expired`, `completed`, `no_show`).
- Barbeiro vê só os próprios atendimentos, valores recebidos, comissões e histórico financeiro individual.
- `completed`/`no_show`: barbeiro responsável, proprietário e admin global autorizado; suporte não; com auditoria.
- BF-021: pagamento corrigido fica `voided`, nunca apagado.

## Técnicas tomadas
| ID | Decisão | Motivo |
|---|---|---|
| TD-01 | Nomenclatura: `starts_at/ends_at`, `*_minutes`, `entity_type`, `created_by`, `avatar_url`, `event_type` | Convenção única (resolve divergências modelo × migrações) |
| TD-02 | Fuso só em `barbershops.timezone` | Fonte única |
| TD-03 | `professionals.membership_id` obrigatório (FK composta); proprietário que atende ganha profissional ligado ao próprio membership `owner` | Mantém integridade multiempresa |
| TD-04 | `profiles` sem e-mail (vem de `auth.users`) | Evita divergência |
| TD-05 | Funções de autorização no schema `private` (fora da API) | Não exponíveis via RPC |
| TD-06 | Privilégios padrão revogados para `anon`/`authenticated`; GRANT mínimo por coluna | RLS não substitui GRANT |
| TD-07 | `profiles.id` → `auth.users` com `ON DELETE RESTRICT` | Excluir usuário exige processo de anonimização (LGPD), não cascata |
| TD-08 | Slug validado por CHECK + lista de reservados; imutável via API | URL pública estável |
| TD-09 | Owner único por barbearia (índice parcial) + constraint trigger deferida ligando `owner_id` ao membership | Consistência sem ciclo de criação |
| TD-10 | `owner_id`, `role`, `user_id` imutáveis; transferência de propriedade exigirá procedimento próprio | Evita escalonamento |
| TD-11 | `audit_logs` append-only (trigger, inclusive TRUNCATE) com `old_data/new_data/actor_type/origin/reason` | Auditoria imutável |
| TD-12 | Triggers de auditoria em tabelas de identidade; segredos (`token_hash`) omitidos | Rastreabilidade sem vazar segredo |
| TD-13 | Admin global exige registro ativo **e** sessão `aal2` (MFA) | MFA obrigatório para o primeiro super_admin |
| TD-14 | Último `super_admin` ativo protegido por trigger | Evita perder acesso global |
| TD-15 | Telefones em E.164 | Necessário para WhatsApp |
| TD-16 | Front valida resposta do banco com Zod; recusa iniciar com chave `service_role` | Defesa em profundidade |

| TD-17 | `plans` nasce vazia: nenhum nome, preço ou limite inventado. O super_admin cadastra o plano único | Valores comerciais são parâmetros pendentes |
| TD-18 | `subscriptions.plan_id` nulo durante o trial; `contracted_price` preservado ao contratar | Histórico de preço; trial sem plano |
| TD-19 | Teste único: índice parcial `trial_started_at is not null` + datas imutáveis + linhas nunca apagadas | Não burlável por recriar a assinatura |
| TD-20 | Uma assinatura viva por barbearia (índice parcial `status <> 'cancelled'`) | Garantia no banco |
| TD-21 | `private.is_subscription_operational` calculada pelo relógio do servidor (trial vigente ou active com período vigente, e barbearia `active`) | Bloqueio imediato sem depender de job |
| TD-22 | Transições de status validadas por trigger; `cancelled` é terminal | Sem ressuscitar assinatura |
| TD-23 | Limite de profissionais no banco (trigger com lock da assinatura) na criação e na reativação; `max_professionals` nulo = ilimitado | Seguro sob concorrência |
| TD-24 | `webhook_events` sem GRANT nem policy (só backend) | Payload não exposto |
| TD-25 | SQLSTATE próprios: `BF402` (não operacional), `BF403` (limite de profissionais) | Front distingue o erro |

| TD-26 | `weekday` 0=domingo..6=sábado; expediente não cruza meia-noite; sobreposição vetada por EXCLUDE (`btree_gist`) | Garantia no banco |
| TD-27 | Dados sensíveis do cliente (e-mail, notas, consentimento) em `customer_details`, só o proprietário lê; auditoria omite `notes` e `email` | PR-07 / LGPD |
| TD-28 | Funções públicas (disponibilidade, reserva, token) executáveis só por `service_role`, via Edge Function com captcha/rate limit por IP | Sem acesso anônimo direto |
| TD-29 | Disponibilidade com fonte única (`interval_is_free`), usada na consulta, reserva, aprovação e agendamento manual | Sem divergência |
| TD-30 | EXCLUDE de `appointments` (`pending`+`confirmed`) + (A) job de expiração + (B) trigger que expira pendentes vencidos sobrepostos no INSERT | Pendente vencido nunca bloqueia |
| TD-31 | Eventos de agendamento e auditoria gerados por trigger (não dependem da função) | Histórico não esquecível |
| TD-32 | Aprovação trava nova e original em ordem de id; reagendamento aprova a nova e cancela a original na mesma transação | Sem deadlock nem estado parcial |
| TD-33 | Reserva pública nunca altera cadastro de cliente existente | Evita adulteração por telefone |
| TD-34 | Token do cliente: hash SHA-256, erro único `invalid_token`, validade até 24 h após o fim | Sem enumeração |

| TD-35 | Notificações enfileiradas por trigger em `appointment_events`, protegidas por EXCEPTION (nunca derrubam o agendamento); consentimento rechecado no claim | AP-08, falha não impede agendar |
| TD-36 | Lembretes 24 h/2 h criados na aprovação e cancelados ao cancelar/recusar/expirar | Sem lembrete obsoleto |
| TD-37 | Retries 1/5/15/60 min, 5 tentativas, lease de 120 s, `SKIP LOCKED` | Provisório, confirmar |
| TD-38 | Financeiro: valores sempre positivos; tipo define o sentido; nunca DELETE; BF-021 via `voided` + `replaces_transaction_id` | BF-021 |
| TD-39 | Receita só de atendimento `completed`; teto = preço do atendimento; idempotência por `(barbershop_id, idempotency_key)` | AP-38 |
| TD-40 | Comissão: regras imutáveis com vigência (EXCLUDE), lançamentos append-only com snapshot e estornos negativos rastreáveis | AP-43 |
| TD-41 | Barbeiro lê financeiro só por funções (`my_received_payments`, `commission_summary`), sem descrição/notas | AP-17/18 |
| TD-42 | Admin: toda ação com MFA (aal2); override de estado exige flag `can_override_appointments` + justificativa ≥10 caracteres + auditoria | Diretriz PE-04 |
| TD-43 | Rate limit no banco (`hit_rate_limit`) + captcha Turnstile na Edge Function; falha de limite nega | Abuso na reserva pública |

## Provisórias (negócio pendente — requisito seguro adotado)
| Pendência | Provisório adotado | Onde |
|---|---|---|
| Limite de barbearias por usuário (PE-19) | 3 | `create_barbershop` (constante `c_max_owned`) |
| Leitura de `audit_logs` | só `super_admin` | RLS |
| Matriz do `support` | sem acesso a nada ainda | RLS |
| Barbeiro edita perfil próprio | `display_name`, `bio`, `avatar_url`; `active` só o proprietário | RLS + trigger |
| Estado `past_due` × `blocked` (PE-20) | Ambos não operacionais; fim do trial → `blocked` | `subscriptions_guard`, `expire_barbershop_trials` |
| Limite durante o trial | Sem limite (trial não tem plano) | `professionals_capacity_guard` |
| Contagem do proprietário-profissional no limite (PE-11) | Proprietário não consome vaga; profissionais convidados e manuais ativos contam | `professionals_capacity_guard` |
| Estados de `subscription_payments` | pending, confirmed, refused, refunded (proposta Fase 012) | CHECK |
| PE-08 expediente | Só o proprietário edita `working_hours`; barbeiro gerencia os próprios bloqueios | RLS |
| PE-09 bloqueio sobre horário ocupado | Permitido; não cancela agendamentos | sem restrição |
| PE-17 pendentes por cliente | Máximo 3 | `create_public_appointment` |
| PE-26 token | Uma finalidade `manage` (consultar, cancelar confirmada, reagendar) | `appointment_access_tokens` |
| PE-05/PE-28 cancelamento pela equipe | Motivo obrigatório; barbeiro responsável e proprietário cancelam pendente ou confirmada | `cancel_appointment_by_staff` |
| PE-06 | Cancelar a original cancela o reagendamento pendente | funções de cancelamento |
| PE-03 | Reagendamento mantém profissional e serviço; usa preço vigente; novo horário não pode sobrepor o original | `request_appointment_reschedule` |
| PE-07 | `completed`/`no_show` terminais; sem função de correção ainda | `appointments_guard` |
| PE-04 | Admin global NÃO tem caminho para marcar estados ainda | só barbeiro responsável e proprietário |
| PE-13/PE-27 | Barbeiro vê nome e telefone; histórico só dos próprios agendamentos | RLS |
| Convite | Validade 72 h (veio de análise anterior, não do Mestre); envio do link é manual até haver provedor de e-mail | `create_barber_invitation` |
| PE-14 estorno | Só proprietário; limite = valor ainda não estornado do pagamento | `register_refund` |
| PE-15 desconto | Não existe desconto; base da comissão = valor recebido | `commission_on_transaction` |
| PE-17 parcial não quitado | Apenas sinalizado por `unsettled_appointments`; sem job/bloqueio | consulta |
| Quem registra pagamento | Só o proprietário (barbeiro só consulta os próprios) | funções |
| Captcha | Cloudflare Turnstile (provedor não escolhido por você; trocável) | Edge Function |
| Telefone sem + | Tratado como Brasil (+55) | Edge Function |
| Matriz do suporte | `support` lê/atende só chamados | RLS `support_tickets` |
| Identidade visual | tokens neutros em `tailwind.config.js` | front |

## Estado das etapas
Feitas (escritas, não executadas): fundação, assinaturas, catálogo, clientes/convites, agendamentos, notificações (fila), financeiro, comissões, administração, Edge Function, telas de reserva/solicitações.

## Próximas etapas (ordem)
1. ~~Assinaturas~~ (feito, migrações 7 e 8). Pendente nela: `apply_verified_subscription_event` (depende do gateway) e agendamento do job `expire_barbershop_trials`.
2. Fila de notificações (disparada por `appointment_events`), financeiro (`voided`, parciais, despesas), comissões.
3. Edge Functions (reserva pública com captcha e rate limit), páginas públicas e painéis.
4. Administração global, integrações reais (WhatsApp, e-mail, gateway), testes finais, LGPD, publicação.


## Decisões de produto e negócio aprovadas (2026-12-03)

As decisões abaixo foram aprovadas pelo proprietário do produto. **O registro nesta seção não significa que os recursos já estejam implementados.** A implementação deverá ocorrer em etapas, com migrations novas quando necessárias.

### Comercial e assinaturas

- Gateway escolhido: **Asaas**.
- Preço do plano único de lançamento: **R$ 39,99 por mês**.
- **Não haverá período de teste gratuito** para novas barbearias.
- O visitante poderá conhecer a plataforma e criar uma conta. O proprietário poderá cadastrar a barbearia e visualizar a oferta/área de contratação, mas o painel operacional e os recursos de gestão só serão liberados após confirmação do pagamento.
- A cobrança será mensal e deverá suportar recorrência pelo Asaas.
- A confirmação da cobrança deverá ocorrer por integração segura no backend, usando webhook validado e idempotente; nunca confiar apenas no redirecionamento do checkout.
- Pagamento confirmado: ativar ou reativar a assinatura automaticamente.
- Pagamento não confirmado, vencido ou inadimplente: manter a barbearia sem acesso operacional, conforme as regras de bloqueio já aprovadas; não conceder período de carência.
- A área de assinatura/regularização deverá continuar acessível mesmo quando o painel operacional estiver bloqueado.
- **Ainda pendente:** decidir explicitamente quais meios serão oferecidos no checkout (cartão, PIX, PIX Automático ou combinação) e confirmar as tarifas/condições comerciais da conta Asaas.
- **Ainda pendente:** definir política operacional para falhas de cobrança recorrente, tentativas de recuperação e comunicação ao proprietário, sem criar carência automática.

### Plataforma pública para clientes (marketplace)

- O BarberFlow terá uma experiência pública para clientes, separada do painel de gestão.
- Rotas aprovadas como direção de arquitetura:
  - `/` — página pública de descoberta de barbearias.
  - `/app` — área autenticada de gestão para proprietários e profissionais.
  - `/b/:slug` — página pública individual da barbearia e ponto de entrada para agendamento.
- A página pública permitirá pesquisar barbearias pelo nome.
- Também permitirá pesquisar por localização: o cliente poderá informar uma cidade/região ou autorizar a localização do dispositivo.
- A permissão de localização será opcional; a pesquisa manual por cidade/região continuará disponível.
- Os resultados poderão ser ordenados por proximidade quando houver localização suficiente.
- A listagem pública exibirá somente barbearias cadastradas no BarberFlow que estejam com assinatura operacional/ativa e tenham perfil público habilitado.
- A página de cada barbearia poderá apresentar fotos, endereço, profissionais, serviços e preços, além do acesso ao agendamento.
- O cliente poderá pesquisar e visualizar barbearias sem criar uma conta. O fluxo de agendamento público existente continuará sendo aproveitado.
- O proprietário precisará informar e manter o endereço da barbearia; a busca por distância exigirá coordenadas geográficas armazenadas para o endereço.
- A estrutura de endereço e os campos de latitude/longitude foram preparados na migration 19. As coordenadas continuam nulas até a integração de um provedor de geocodificação.
- **Ainda pendente:** escolher um provedor de geocodificação adequado ao uso comercial, definir cache/limites/custos e implementar o preenchimento automático de coordenadas. Não usar a localização do dispositivo do proprietário como substituto do endereço comercial.
- Também seguem pendentes a política de visibilidade/consentimento de localização, ordenação/paginação dos resultados e critérios de qualidade dos perfis.

### Cadastro e contato público da barbearia

- O endereço físico será **obrigatório** no cadastro da barbearia.
- O formulário deverá coletar, no mínimo: CEP, logradouro, número, complemento (opcional), bairro, cidade e estado/UF. O país será Brasil por padrão no lançamento, mantendo o modelo preparado para expansão.
- O endereço será exibido no perfil público e servirá de base para a busca por localização/proximidade. Quando tecnicamente viável, o sistema deverá obter e armazenar latitude/longitude por geocodificação do endereço; não solicitar a localização do dispositivo do proprietário como substituto do endereço comercial.
- O telefone de contato da barbearia será **obrigatório**, com DDD e validação/normalização para E.164. Ele será exibido no perfil público como opção de contato.
- O link do Instagram será **opcional**. Quando informado, deverá ser validado/normalizado e exibido como link no perfil público.
- Esses dados deverão poder ser editados pelo proprietário depois do cadastro. A ausência de Instagram não poderá impedir o cadastro nem a publicação do perfil.
- A implementação de cadastro, edição e exposição dos dados na página pública está preparada na branch `redesign/catalogo-visual`, incluindo compatibilidade dos registros antigos; a migration 19 ainda não foi aplicada ao banco remoto.
- O telefone de contato da barbearia é um dado comercial público e deverá permanecer distinto dos telefones pessoais dos profissionais e dos clientes.

### Separação entre decisões e implementação

- A interface pública de descoberta, a nova rota `/app`, o checkout Stripe, os webhooks e a ativação/bloqueio comercial ainda precisam ser implementados e testados.
- O schema original foi criado com trial de 7 dias. A remoção do trial automático foi preparada na migration 22; ela ainda precisa ser validada e aplicada nos ambientes apropriados.
- Não editar migrations anteriores já aplicadas nem alterar o banco remoto sem autorização explícita do proprietário.
- Até a implementação e validação do novo fluxo, não considerar a cobrança Stripe ou o marketplace como funcionalidades disponíveis em produção.

### Cobrança BarberFlow via Stripe (aprovado em 2026-12-07)

- Provedor de pagamento: **Stripe**. Não usar Asaas.
- Plano único: **R$ 39,99 por mês**, sem período gratuito.
- **Cartão de crédito:** Stripe Billing, assinatura mensal com renovação automática.
- **Pix:** pagamento avulso de R$ 39,99 por ciclo, com renovação manual pelo proprietário. Não apresentar Pix como recorrente/automático: contas Stripe brasileiras aceitam Pix para pagamentos únicos, mas não Pix Automático recorrente.
- A assinatura Pix só fica ativa após confirmação do pagamento pelo webhook assinado da Stripe. A cada ciclo, deve existir uma nova cobrança; ausência de pagamento até o vencimento encerra o acesso operacional, sem período de carência.
- O cartão só ativa/renova o período após confirmação confiável de pagamento da Stripe; redirecionamento de sucesso do Checkout não é prova de pagamento.
- O backend deverá validar usuário autenticado e papel owner da barbearia antes de criar Checkout. Chaves secretas e webhook signing secret ficam exclusivamente nos secrets do Supabase Edge Functions; nunca no frontend nem no Git.
- Webhooks devem validar assinatura sobre o corpo bruto, ser idempotentes por ID do evento e registrar eventos em `webhook_events`. Não confiar em valores, status, barbershop_id ou redirects enviados pelo navegador.
- A ativação local deve preservar uma única assinatura não cancelada por barbearia, os estados existentes e a regra de bloqueio calculada pelo relógio do servidor.
- A implementação ainda depende de preparar a persistência dos IDs de Customer/Checkout/Subscription/PaymentIntent e a associação segura dos pagamentos com a barbearia; revisar o schema antes de criar migration nova.
- O Pix manual exige uma tela para gerar/consultar a cobrança de cada ciclo e uma rotina de aviso/renovação. A confirmação deve ocorrer por webhook, não por botão do usuário.
- A conta Stripe e os testes de produção só poderão ser configurados pelo titular adulto/legalmente autorizado da operação. Desenvolvimento e testes devem usar ambiente de teste até a revisão final.

### Fluxo de entrada e separação de públicos (2026-12-05)

- A rota raiz `/` será a entrada pública padrão do BarberFlow e deverá abrir a experiência de descoberta para qualquer visitante, sem exigir login.
- O visitante será tratado como cliente por padrão: poderá pesquisar e visualizar barbearias, consultar perfis, serviços, profissionais e preços e solicitar agendamentos sem criar conta ou entrar no sistema.
- O fluxo público de agendamento existente em `/b/:slug` será mantido e integrado à descoberta da página inicial. O acompanhamento por token em `/r/:token` também continuará público, sem login.
- A página inicial pública deverá apresentar uma opção claramente separada, como **“Tenho uma barbearia”** ou **“Sou barbeiro”**, para quem deseja cadastrar e administrar um estabelecimento.
- Essa opção levará a uma página comercial que explica o BarberFlow, seus benefícios e o plano único de lançamento de R$ 39,99 por mês, deixando explícito que o uso operacional exige assinatura paga.
- Para cadastrar e administrar uma barbearia, o proprietário deverá criar uma conta e autenticar-se. A conta autenticada será usada para o painel e para administrar a assinatura. Isso não cria nem exige contas para clientes.
- O fluxo do proprietário será: conhecer a oferta → criar conta/entrar → preencher os dados da barbearia → visualizar e concluir a contratação → aguardar confirmação segura do pagamento → receber ativação operacional automática → acessar o painel.
- O cadastro da barbearia e a contratação deverão ser etapas distintas e com estados claros. Antes da confirmação do pagamento, o proprietário poderá acessar apenas as etapas necessárias de cadastro, checkout e regularização; não poderá usar agenda, catálogo operacional, financeiro ou demais recursos de gestão.
- O painel de gestão será acessado por `/app` e exigirá autenticação. Rotas atuais do painel que dependem de login deverão ser migradas para esse espaço; `/` deixará de redirecionar visitantes para login ou painel.
- A rota `/sou-barbeiro` será a página comercial. `/cadastro` será a entrada de criação de conta do proprietário; a rota atual `/signup` poderá ser mantida como alias/compatibilidade durante a transição.
- Profissionais convidados continuarão entrando por convite e autenticação, sem alterar o fluxo de clientes públicos.
- Não solicitar login, senha ou cadastro do cliente para pesquisar, visualizar barbearias, solicitar agendamento, consultar ou cancelar pelo link de acompanhamento.
- Essas são decisões de produto e fluxo. **Não significam que as rotas, marketplace, checkout ou controle de acesso já estejam implementados.** A implementação deverá ser feita em etapas, preservando a segurança do backend e sem alterar o banco remoto sem autorização explícita.



### Revisão comercial aprovada (2026-12-10) — teste gratuito e demonstração

Esta decisão **substitui** as decisões anteriores de 2026-12-03 e 2026-12-07 que removiam o teste gratuito.

- O visitante deve conhecer o produto antes de criar uma conta ou receber uma proposta de pagamento.
- A rota `/sou-barbeiro` deve explicar benefícios reais: agenda e solicitações, equipe, catálogo, financeiro, página pública, link e QR Code.
- A rota pública `/demonstracao` deve apresentar uma prévia navegável das áreas principais, com dados explicitamente fictícios e sem acesso a dados de clientes reais.
- Após criar a conta e cadastrar a barbearia, o backend inicia automaticamente um único teste gratuito de 7 dias por barbearia, dentro da mesma transação de criação.
- Durante o teste, a barbearia pode usar os recursos operacionais. Ao terminar, o acesso operacional é bloqueado e o proprietário pode acessar a área de assinatura para escolher um ciclo de pagamento.
- A regra de um único trial por barbearia permanece garantida pelo índice parcial e pela imutabilidade das datas. Barbearias com histórico de assinatura não recebem um segundo trial.
- Barbearias ativas já existentes sem qualquer registro de assinatura recebem um único trial na migração de restauração; históricos existentes são preservados.
- O Pix continua sendo pagamento avulso, com renovação manual. A ativação/renovação depende exclusivamente da confirmação validada pelo webhook do Stripe.
- Os testes de pagamento permanecem no ambiente de teste até revisão final e autorização adequada para qualquer operação comercial real.


### Entrada de barbeiros por código e aprovação (2026-12-11)

- O cadastro terá uma opção separada para **Sou barbeiro**. Novos profissionais podem criar uma conta profissional (`account_type = barber`) ou entrar com uma conta profissional existente.
- No painel do proprietário, a área **Equipe e acessos** permite gerar um código reutilizável da barbearia. Gerar outro código revoga o anterior.
- O barbeiro informa o código na área **Entre na sua barbearia**. O código apenas identifica o estabelecimento e cria uma solicitação pendente; não concede acesso.
- O proprietário aprova ou recusa cada solicitação. Somente a aprovação cria o vínculo ativo em `memberships` e o perfil em `professionals`.
- O código é armazenado no banco somente como hash; o valor bruto é exibido ao proprietário no momento da geração.
- Contas de cliente não podem solicitar vínculo profissional. Clientes continuam usando o agendamento público sem login.
- O fluxo antigo de convites por e-mail deixa de ser o caminho padrão. A rota de aceitação antiga permanece temporariamente para compatibilidade com convites já emitidos.
- A implementação exige a migration `20261211150000_barber_self_service_join.sql`; ela deve ser revisada e aplicada separadamente, com autorização explícita. Nenhuma alteração remota é autorizada por esta decisão.
