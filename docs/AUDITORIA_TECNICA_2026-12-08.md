# Auditoria técnica BarberFlow — 08/12/2026

## Escopo e limites

Revisão estática do código e das migrations no repositório. Não houve acesso de escrita ao Supabase, execução de migrations, alteração de dados, teste de pagamento real ou execução de build/testes nesta auditoria. A última leitura do histórico remoto disponível indicava produção aplicada até a migration 18; confirmar novamente antes de qualquer implantação.

## Bloqueadores de produção

1. **Banco remoto fora de sincronia.** O frontend chama `public.create_barbershop` com os campos comerciais/endereço introduzidos na migration 19. O banco registrado até a migration 18 ainda possui a assinatura antiga de três argumentos. A migration 21 adiciona `profiles.account_type`, consultada pelo `AuthProvider`. Sem aplicar e validar as migrations pendentes em ambiente de desenvolvimento primeiro, o cadastro pode falhar na RPC e a autenticação pode não conseguir classificar a conta.
2. **Cobrança ainda não implementada.** A migration 22 deixa de criar trial/assinatura automaticamente. O `AppLayout` bloqueia o uso quando não encontra assinatura operacional. O documento `STRIPE_BILLING_IMPLEMENTATION.md` é apenas uma especificação: não há checkout, webhook Stripe nem fluxo Pix implementado. Assim, uma barbearia recém-criada fica sem caminho de contratação/ativação no produto atual.
3. **Validação operacional insuficiente.** Os testes pgTAP não foram executados nesta revisão e não há workflow de CI configurado. Não aprovar implantação em produção antes de rodar typecheck, build, testes de banco e smoke tests num projeto Supabase de desenvolvimento.

## Correções preparadas nesta branch

- Onboarding: respeita o limite documentado de três barbearias próprias e evita retorno condicional antes do hook `useForm`.
- Erros de criação: mensagens específicas para slug duplicado, limite, tipo de conta, perfil comercial inválido e RPC/schema desatualizado.
- Migration 23: preserva no JSON público os campos de contato/localização adicionados na migration 19. A versão anterior da função `get_public_barbershop` os omitia ao ser substituída.
- Migration 24: corrige o limite de profissionais para não contar o proprietário quando ele também possui registro profissional. Profissionais manuais e barbeiros convidados continuam contando.
- Testes pgTAP: fixtures operacionais atualizadas para criar assinatura paga de teste (o trial automático foi removido); teste de capacidade atualizado para a regra do proprietário; novo teste cobre profissional manual na disponibilidade e na vitrine pública.
- CI: workflow GitHub Actions adicionado para typecheck/build e testes locais Supabase/pgTAP. A execução ainda não foi confirmada; a consulta ao commit não retornou runs/status.

## Outros itens pendentes identificados

- Worker/provedor de notificações WhatsApp/e-mail ainda não implementado.
- Painel administrativo global e área completa do cliente ainda incompletos.
- Fluxos de comissões e painel financeiro individual do profissional incompletos.
- A documentação de onboarding/testes do README está desatualizada em relação à quantidade e ao estado atual das migrations/testes.
- Revisar em execução RLS, privilégios de funções `SECURITY DEFINER`, grants, triggers, concorrência de agendamentos e comportamento da Edge Function. A leitura estática não comprova segurança em runtime.
- Confirmar a regra de capacidade com o plano real: a migration 24 corrige a contagem do proprietário, mas ainda é necessário testar inserção/reativação concorrente e todos os papéis.

## Sequência segura antes de produção

1. Sincronizar uma branch de desenvolvimento e confirmar o estado real do histórico remoto.
2. Aplicar migrations 19–24 somente em um projeto Supabase de desenvolvimento, após backup/exportação e revisão.
3. Confirmar que o GitHub Actions executou o workflow; executar/inspecionar todos os testes pgTAP, `npm run typecheck` e `npm run build`; corrigir qualquer falha.
4. Testar cadastro de conta empresarial, criação de barbearia, criação de profissional manual, catálogo público, disponibilidade e reserva.
5. Implementar e testar checkout/webhook/Pix com credenciais de ambiente de teste antes de liberar cobrança real.
6. Só depois preparar janela de implantação em produção, backup verificado e plano de rollback.

**Status:** correções de código preparadas em branch/PR; não mescladas nem implantadas. Banco de produção não foi alterado.
