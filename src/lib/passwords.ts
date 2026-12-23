export const MIN_PASSWORD_LENGTH = 8;

// "password123" is what seeded accounts start with. The others are what people
// tend to pick instead of it.
const COMMON_PASSWORDS = new Set([
  "password", "password1", "password12", "password123", "password1234", "passw0rd", "12345678", "123456789", "1234567890",
  "11111111", "00000000", "87654321", "qwerty123", "qwertyuiop", "abcd1234", "abc12345", "admin123", "admin1234", "welcome1",
  "welcome123", "iloveyou", "taskcraft", "taskcraft123", "janatabank", "janatabank123", "bangladesh",
]);

export function isCommonPassword(password: string) {
  return COMMON_PASSWORDS.has(password.trim().toLowerCase());
}

// Why someone can't choose this password for themselves, or null when they can.
export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `New password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  if (isCommonPassword(password)) return "That password is too easy to guess. Choose another one";
  return null;
}
