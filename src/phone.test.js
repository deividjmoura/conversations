const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizePhone, validatePhone } = require('./phone');

test('normaliza número internacional formatado', () => {
  assert.equal(normalizePhone('+55 (47) 99616-2721'), '5547996162721');
  assert.equal(validatePhone('+55 (47) 99616-2721'), '5547996162721');
});

test('aceita comprimentos internacionais entre 8 e 15 dígitos', () => {
  assert.equal(validatePhone('12345678'), '12345678');
  assert.equal(validatePhone('123456789012345'), '123456789012345');
});

test('rejeita número vazio, curto, longo ou iniciado por zero', () => {
  for (const value of ['', '1234567', '012345678', '1234567890123456']) {
    assert.throws(() => validatePhone(value), /Número inválido/);
  }
});

test('não altera números válidos já armazenados', () => {
  assert.equal(validatePhone('5511999999999'), '5511999999999');
});
