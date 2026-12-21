export function getDownloadUrl(platform, config = {}) {
  const value = platform === "android"
    ? config.androidApkUrl
    : platform === "ios"
      ? config.iosStoreUrl
      : "";

  if (typeof value !== "string" || value.trim() === "") return null;

  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export function detectPlatform(userAgent = "", platform = "", touchPoints = 0) {
  if (/android/i.test(userAgent)) return "android";
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "ios";
  if (platform === "MacIntel" && touchPoints > 1) return "ios";
  return null;
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  const config = window.BRIEFLY_CONFIG || {};
  const platformMessage = document.querySelector("#platform-message");
  const primaryButton = document.querySelector("#primary-download");
  const androidStatus = document.querySelector("#android-status");
  const iosStatus = document.querySelector("#ios-status");
  const detectedPlatform = detectPlatform(
    navigator.userAgent,
    navigator.platform,
    navigator.maxTouchPoints || 0,
  );

  function platformLabel(platform) {
    return platform === "android" ? "Android" : "iOS";
  }

  function showMissingUrl(platform) {
    const message = `Le lien ${platformLabel(platform)} n’est pas encore configuré.`;
    platformMessage.textContent = message;
    (platform === "android" ? androidStatus : iosStatus).textContent = message;
  }

  function openPlatform(platform) {
    const url = getDownloadUrl(platform, config);
    if (!url) {
      showMissingUrl(platform);
      return;
    }
    window.location.assign(url);
  }

  primaryButton.addEventListener("click", () => {
    if (detectedPlatform) {
      openPlatform(detectedPlatform);
      return;
    }

    document.querySelector("#telechargements").scrollIntoView({ behavior: "smooth" });
    document.querySelector('[data-platform="android"]').focus();
    platformMessage.textContent = "Choisissez Android ou iPhone / iPad ci-dessous.";
  });

  document.querySelectorAll("[data-platform]").forEach((button) => {
    const platform = button.dataset.platform;
    const status = platform === "android" ? androidStatus : iosStatus;
    if (!getDownloadUrl(platform, config)) {
      status.textContent = `Lien ${platformLabel(platform)} à configurer.`;
    }
    button.addEventListener("click", () => openPlatform(platform));
  });

  if (detectedPlatform) {
    const url = getDownloadUrl(detectedPlatform, config);
    platformMessage.textContent = url
      ? `Appareil ${platformLabel(detectedPlatform)} détecté.`
      : `Appareil ${platformLabel(detectedPlatform)} détecté ; le lien de téléchargement sera bientôt disponible.`;
  } else {
    platformMessage.textContent = "Plateforme non détectée : choisissez Android ou iPhone / iPad ci-dessous.";
  }

  const animation = document.querySelector(".logo-animation");
  const staticLogo = document.querySelector(".logo-static");
  if (animation && staticLogo) {
    const showStaticLogo = () => {
      animation.pause();
      animation.hidden = true;
      staticLogo.hidden = false;
    };
    animation.addEventListener("error", showStaticLogo);
    animation.querySelectorAll("source").forEach((source) => {
      source.addEventListener("error", showStaticLogo);
    });
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      showStaticLogo();
    } else if (animation.error || animation.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) {
      showStaticLogo();
    }
  }
}
