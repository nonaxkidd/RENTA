import type { IVerification } from "../models/User";
import { deleteEncryptedDoc } from "./files";

export async function purgeVerificationFiles(verification?: IVerification | null) {
  if (!verification) return;
  const keys = [verification.idDocumentKey, verification.authorityDocumentKey].filter(
    (key): key is string => Boolean(key)
  );
  for (const key of keys) {
    await deleteEncryptedDoc(key);
  }
}

export function clearVerificationFiles(verification: IVerification) {
  verification.idDocumentKey = undefined;
  verification.idDocumentMime = undefined;
  verification.authorityDocumentKey = undefined;
  verification.authorityDocumentMime = undefined;
  verification.idDocumentUrl = undefined;
  verification.authorityDocumentUrl = undefined;
}

export function verificationDocsReadable(verification?: IVerification | null) {
  if (!verification) return false;
  return Boolean(verification.idDocumentKey || verification.authorityDocumentKey);
}