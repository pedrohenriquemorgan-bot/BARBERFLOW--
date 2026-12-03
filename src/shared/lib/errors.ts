const MESSAGES: Record<string, string> = {
  subscription_not_operational: 'Assinatura não operacional: o painel está bloqueado.',
  professional_limit_reached: 'Limite de profissionais do plano atingido.',
  professional_already_exists: 'Você já está cadastrado como profissional.',
  overpayment: 'O valor excede o que ainda falta receber.',
  appointment_not_completed: 'Só é possível registrar pagamento de atendimento concluído.',
  invalid_payment_method: 'Forma de pagamento inválida ou inativa.',
  idempotency_conflict: 'Esta operação já foi registrada com valores diferentes.',
  invitation_invalid: 'Convite inválido, expirado ou destinado a outro e-mail.',
  already_member: 'Você já participa desta barbearia.',
  forbidden: 'Sem permissão para esta ação.',
};

/** Traduz erros do banco para mensagens ao usuário, sem expor detalhes internos. */
export function describeError(e: unknown, fallback = 'Não foi possível concluir a ação.'): string {
  const err = e as { message?: string; code?: string };
  const msg = err.message ?? '';
  const key = Object.keys(MESSAGES).find((k) => msg.includes(k));
  if (key) return MESSAGES[key]!;
  if (err.code === '23P01') return 'Este intervalo sobrepõe outro já cadastrado.';
  if (err.code === '23505') return 'Já existe um registro igual.';
  if (err.code === '42501') return 'Sem permissão para esta ação.';
  if (err.code === '23514' || err.code === '22023') return 'Dados inválidos. Confira os campos.';
  return fallback;
}

export const parseMoney = (value: string): number => Number(value.replace(/\./g, '').replace(',', '.'));
