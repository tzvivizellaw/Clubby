import { authenticator } from "otplib";

authenticator.options = { window: 1 };
export function newMfaSecret() { return authenticator.generateSecret(); }
export function mfaKeyUri(email: string, secret: string) { return authenticator.keyuri(email, "Family Finance OS", secret); }
export function verifyTotp(token: string, secret: string) { return /^\d{6}$/.test(token) && authenticator.verify({ token, secret }); }
