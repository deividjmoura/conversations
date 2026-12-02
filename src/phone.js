function normalizePhone(value) {
  return String(value || '').replace(/\D/g, '');
}

function validatePhone(value) {
  const phone = normalizePhone(value);
  if (!/^[1-9]\d{7,14}$/.test(phone)) {
    throw new Error('Número inválido. Informe o DDI + DDD + número, com 8 a 15 dígitos.');
  }
  return phone;
}

module.exports = { normalizePhone, validatePhone };
