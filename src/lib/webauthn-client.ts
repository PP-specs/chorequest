"use client";

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential !== "undefined" &&
    typeof navigator.credentials !== "undefined"
  );
}

function base64UrlToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const buf = new ArrayBuffer(raw.length);
  const arr = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i++) {
    arr[i] = raw.charCodeAt(i);
  }
  return arr;
}

function bufferToBase64Url(buf: ArrayBuffer | null | undefined): string {
  if (!buf) return "";
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export type BiometricMode = "face" | "touch";

export function detectDeviceLabel(mode: BiometricMode = "face"): string {
  if (typeof navigator === "undefined") {
    return mode === "touch" ? "Touch ID Fallback" : "Passkey Device";
  }
  const ua = navigator.userAgent || "";
  if (mode === "touch") {
    if (/Macintosh|Mac OS/i.test(ua)) return "Mac Touch ID";
    if (/iPhone|iPad/i.test(ua)) return "Touch ID / Fallback";
    return "Touch ID / Passkey Fallback";
  }
  if (/iPhone/i.test(ua)) return "iPhone Face ID";
  if (/iPad/i.test(ua)) return "iPad Face ID / Touch ID";
  if (/Android/i.test(ua)) return "Android Biometrics";
  if (/Macintosh|Mac OS/i.test(ua)) return "Mac Touch ID";
  if (/Windows/i.test(ua)) return "Windows Hello";
  return "Browser Passkey";
}

export function getBiometricUiLabels() {
  if (typeof navigator === "undefined") {
    return {
      primary: "Face ID / Touch ID",
      unlockBtn: "Unlock with Face ID / Touch ID",
      touchFallbackBtn: "Use Touch ID / Passkey Fallback",
    };
  }
  const ua = navigator.userAgent || "";
  if (/iPhone/i.test(ua)) {
    return {
      primary: "Face ID / Touch ID",
      unlockBtn: "Unlock with Face ID",
      touchFallbackBtn: "Face ID unavailable? Use Touch ID / Passkey",
    };
  }
  if (/iPad|Macintosh|Mac OS/i.test(ua)) {
    return {
      primary: "Touch ID / Face ID",
      unlockBtn: "Unlock with Touch ID / Face ID",
      touchFallbackBtn: "Use Fallback Passkey",
    };
  }
  return {
    primary: "Face ID / Touch ID / Passkey",
    unlockBtn: "Unlock with Face ID / Passkey",
    touchFallbackBtn: "Use Touch ID / Fallback Passkey",
  };
}

export async function checkPlatformBiometricAvailable(): Promise<boolean> {
  if (!isWebAuthnSupported()) return false;
  try {
    if (
      typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable ===
      "function"
    ) {
      return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
    return true;
  } catch {
    return isWebAuthnSupported();
  }
}

export async function runPasskeyRegistration(
  options: {
    challenge: string;
    rp: { name: string; id: string };
    user: { id: string; name: string; displayName: string };
    pubKeyCredParams: PublicKeyCredentialParameters[];
    timeout?: number;
    attestation?: AttestationConveyancePreference;
    authenticatorSelection?: AuthenticatorSelectionCriteria;
    excludeCredentials?: { id: string; type: "public-key" }[];
  },
  mode: BiometricMode = "face"
) {
  let credential: PublicKeyCredential | null = null;
  try {
    credential = (await navigator.credentials.create({
      publicKey: {
        challenge: base64UrlToUint8Array(options.challenge),
        rp: options.rp,
        user: {
          ...options.user,
          id: base64UrlToUint8Array(options.user.id),
        },
        pubKeyCredParams: options.pubKeyCredParams,
        timeout: options.timeout ?? 60000,
        attestation: options.attestation ?? "none",
        authenticatorSelection: options.authenticatorSelection,
        excludeCredentials: (options.excludeCredentials || []).map((c) => ({
          id: base64UrlToUint8Array(c.id),
          type: c.type,
        })),
      },
    })) as PublicKeyCredential | null;
  } catch (err) {
    const domErr = err as { name?: string; message?: string };
    if (domErr?.name === "InvalidStateError") {
      throw new Error("Biometric passkey is already set up on this device!");
    }
    if (domErr?.name === "NotAllowedError") {
      throw new Error(
        "Face ID / Touch ID setup was cancelled or iCloud Keychain / Passcode is disabled on this device."
      );
    }
    throw err;
  }

  if (!credential) {
    throw new Error("Biometric setup was cancelled.");
  }

  const resp = credential.response as AuthenticatorAttestationResponse & {
    getPublicKey?: () => ArrayBuffer | null;
    getPublicKeyAlgorithm?: () => number;
    getTransports?: () => string[];
    getAuthenticatorData?: () => ArrayBuffer;
  };

  return {
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    publicKey: bufferToBase64Url(resp.getPublicKey?.()),
    publicKeyAlgorithm: resp.getPublicKeyAlgorithm?.(),
    transports: resp.getTransports?.() || [],
    deviceLabel: detectDeviceLabel(mode),
    response: {
      clientDataJSON: bufferToBase64Url(resp.clientDataJSON),
      authenticatorData: bufferToBase64Url(resp.getAuthenticatorData?.()),
      attestationObject: bufferToBase64Url(resp.attestationObject),
    },
  };
}

export async function runPasskeyAuthentication(options: {
  challenge: string;
  rpId: string;
  timeout?: number;
  userVerification?: UserVerificationRequirement;
  allowCredentials: {
    id: string;
    type: "public-key";
    transports?: AuthenticatorTransport[];
  }[];
}) {
  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge: base64UrlToUint8Array(options.challenge),
      rpId: options.rpId,
      timeout: options.timeout ?? 60000,
      userVerification: options.userVerification ?? "preferred",
      allowCredentials: options.allowCredentials.map((c) => ({
        id: base64UrlToUint8Array(c.id),
        type: c.type,
        ...(c.transports ? { transports: c.transports } : {}),
      })),
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error("Biometric sign-in was cancelled.");
  }

  const resp = credential.response as AuthenticatorAssertionResponse;
  return {
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    response: {
      clientDataJSON: bufferToBase64Url(resp.clientDataJSON),
      authenticatorData: bufferToBase64Url(resp.authenticatorData),
      signature: bufferToBase64Url(resp.signature),
    },
  };
}
