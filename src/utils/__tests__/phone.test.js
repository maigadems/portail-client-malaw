import { normalizeSenegalPhone } from '../phone';

describe('normalizeSenegalPhone', () => {
  it.each([
    ['771234567', '+221771234567'],
    ['77 123 45 67', '+221771234567'],
    ['+221 77 123 45 67', '+221771234567'],
    ['00221771234567', '+221771234567'],
    ['221781234567', '+221781234567'],
    ['70-123-45-67', '+221701234567'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeSenegalPhone(input)).toBe(expected);
  });

  it.each(['', '7712345', '77123456', '7712345678', '331234567', 'abc'])('refuse %s', (input) => {
    expect(normalizeSenegalPhone(input)).toBeNull();
  });
});
