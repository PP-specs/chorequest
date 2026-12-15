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

export function detectDeviceLabel(): string {
  if (typeof navigator === "undefined") return "Passkey Device";
  const ua = navigator.userAgent || "";
  if (/iPhone/i.test(ua)) return "iPhone Face ID";
  if (/iPad/i.test(ua)) return "iPad Biometrics";
  if (/Android/i.test(ua)) return "Android Biometrics";
  if (/Macintosh|Mac OS/i.test(ua)) return "Mac Touch ID";
  if (/Windows/i.test(ua)) return "Windows Hello";
  return "Browser Passkey";
}

export async function runPasskeyRegistration(options: {
  challenge: string;
  rp: { name: string; id: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: PublicKeyCredentialParameters[];
  timeout?: number;
  attestation?: AttestationConveyancePreference;
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  excludeCredentials?: { id: string; type: "public-key" }[];
}) {
  const credential = (await navigator.credentials.create({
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

  if (!credential) {
    throw new Error("Passkey registration was cancelled.");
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
    deviceLabel: detectDeviceLabel(),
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
      userVerification: options.userVerification ?? "required",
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
