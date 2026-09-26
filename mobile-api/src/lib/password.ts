import bcrypt from "bcryptjs";

const ROUNDS = 12;

// Compared against when the email doesn't exist, so response time doesn't reveal which emails are registered.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= bcrypt.hash("temelite-dummy-password", ROUNDS));

export const hashPassword = (password: string) => bcrypt.hash(password, ROUNDS);

export async function verifyPassword(password: string, hash: string | null | undefined) {
  const matches = await bcrypt.compare(password, hash ?? (await getDummyHash()));
  return Boolean(hash) && matches;
}
