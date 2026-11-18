export function validateName(value) {
  const name = value.trim();
  if (!name || name.length > 80)
    throw new Error('Enter a name between 1 and 80 characters.');
  return name;
}

export function validateEmail(value) {
  const email = value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new Error('Enter a valid email address.');
  return email;
}

export function validatePassword(password, confirmation) {
  if (password.length < 6)
    throw new Error('Use at least 6 characters for your password.');
  if (password !== confirmation) throw new Error('Your passwords do not match.');
  return password;
}
