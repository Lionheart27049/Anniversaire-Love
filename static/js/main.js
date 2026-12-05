/* Parcours public : prénom, éventuelle vidéo, puis mot et photo facultative. */
(() => {
  "use strict";

  const welcome = document.querySelector("#welcome-screen");
  const intro = document.querySelector("#intro-screen");
  const memory = document.querySelector("#memory-screen");
  const visitorForm = document.querySelector("#visitor-form");
  const messageForm = document.querySelector("#message-form");
  const nameInput = document.querySelector("#visitor-name");
  const video = document.querySelector("#intro-video");
  const videoBackdrop = document.querySelector("#intro-video-backdrop");
  const messageFeedback = document.querySelector("#message-feedback");
  const photoInput = document.querySelector("#visitor-photo");
  const previewWrap = document.querySelector("#photo-preview-wrap");
  const preview = document.querySelector("#photo-preview");
  const introFeedback = document.querySelector("#intro-feedback");
  const introAudioToggle = document.querySelector("#intro-audio-toggle");
  const ambientAudio = document.querySelector("#ambient-audio");
  const musicToggles = [...document.querySelectorAll("[data-audio-toggle]")];

  function updateMusicControls(state = "paused") {
    const isPlaying = state === "playing";
    const label = isPlaying
      ? "Mettre la musique en pause"
      : state === "blocked"
        ? "Autoplay bloqué — toucher pour activer la musique"
        : state === "error"
          ? "Lecture impossible — réessayer la musique"
          : "Activer la musique";
    for (const button of musicToggles) {
      button.classList.toggle("is-playing", isPlaying);
      button.setAttribute("aria-label", label);
      button.title = state === "blocked" ? "Touchez pour autoriser la lecture audio." : "";
      const text = button.querySelector("[data-music-label]");
      if (text) text.textContent = isPlaying ? "Pause musique" : state === "error" ? "Lecture impossible" : "Activer la musique";
    }
  }

  async function toggleAmbientMusic() {
    if (!ambientAudio) return;
    try {
      if (ambientAudio.paused) {
        await ambientAudio.play();
        updateMusicControls("playing");
      } else {
        ambientAudio.pause();
        updateMusicControls("paused");
      }
    } catch {
      updateMusicControls("error");
    }
  }

  function stopAmbientMusic() {
    if (!ambientAudio) return;
    ambientAudio.pause();
    ambientAudio.currentTime = 0;
    updateMusicControls("paused");
  }

  function reportVideoError(error) {
    /* Les blocages d'autoplay ont une action de secours visible à l'écran. */
    if (!introFeedback) return;
    if (error?.name === "NotAllowedError") {
      introFeedback.textContent = "La lecture automatique est bloquée. Appuie sur « Activer le son ».";
    } else {
      introFeedback.textContent = "La vidéo n'a pas pu démarrer. Utilise ses commandes pour réessayer.";
    }
  }

  function syncVideoAudioButton() {
    if (!video || !introAudioToggle) return;
    const soundIsOn = !video.muted;
    introAudioToggle.textContent = soundIsOn ? "Couper le son" : "Activer le son";
    introAudioToggle.setAttribute(
      "aria-label",
      soundIsOn ? "Couper le son de la vidéo" : "Activer le son de la vidéo",
    );
  }

  function showMemory() {
    video?.pause();
    videoBackdrop?.pause();
    intro.classList.add("is-leaving");
    window.setTimeout(() => {
      intro.classList.add("is-hidden");
      memory.classList.remove("is-hidden");
    }, 550);
  }

  function startBackdropVideo() {
    if (!videoBackdrop || !video) return;
    videoBackdrop.currentTime = video.currentTime;
    videoBackdrop.play().catch((error) => {
      intro.classList.add("intro-screen--backdrop-error");
      console.error("La vidéo floutée d'arrière-plan ne peut pas être lue.", error);
    });
  }

  function synchronizeBackdropVideo() {
    if (!videoBackdrop || !video || videoBackdrop.seeking) return;
    if (Math.abs(videoBackdrop.currentTime - video.currentTime) > 0.35) {
      videoBackdrop.currentTime = video.currentTime;
    }
  }

  function startIntroduction() {
    welcome.classList.add("is-hidden");
    if (!window.SITE_CONFIG?.introVideo) {
      stopAmbientMusic();
      window.setTimeout(showMemory, 450);
      return;
    }
    intro.classList.remove("is-hidden");
    /* L'autoplay silencieux est autorisé par les navigateurs mobiles;
       le son est activé explicitement par le premier toucher sur le bouton. */
    video.muted = true;
    video.volume = 1;
    syncVideoAudioButton();
    video.play().then(() => {
      introFeedback.textContent = "";
      stopAmbientMusic();
    }).catch(reportVideoError);
  }

  visitorForm.addEventListener("submit", (event) => {
    const form = event.currentTarget;
    event.preventDefault();
    const name = form.querySelector("#visitor-name").value.trim();
    if (!name) return;
    document.querySelector("#visitor-greeting").textContent = name;
    startIntroduction();
  });

  document.querySelector("#intro-skip").addEventListener("click", () => {
    stopAmbientMusic();
    showMemory();
  });
  video?.addEventListener("ended", showMemory);
  video?.addEventListener("play", startBackdropVideo);
  video?.addEventListener("timeupdate", synchronizeBackdropVideo);
  video?.addEventListener("seeking", synchronizeBackdropVideo);
  video?.addEventListener("pause", () => videoBackdrop?.pause());
  video?.addEventListener("error", () => {
    if (introFeedback) introFeedback.textContent = "Impossible de charger la vidéo. Vérifie le fichier intro.mp4.";
  });
  video?.addEventListener("play", () => {
    if (introFeedback) introFeedback.textContent = "";
  });
  video?.addEventListener("volumechange", syncVideoAudioButton);
  introAudioToggle?.addEventListener("click", () => {
    if (!video) return;
    video.muted = !video.muted;
    video.volume = 1;
    syncVideoAudioButton();
    if (video.paused) video.play().then(() => {
      introFeedback.textContent = "";
    }).catch(reportVideoError);
  });

  photoInput.addEventListener("change", () => {
    const file = photoInput.files?.[0];
    if (!file) {
      previewWrap.classList.add("is-hidden");
      preview.removeAttribute("src");
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
      messageFeedback.textContent = "Choisis une image JPG, PNG ou WebP de 8 Mo maximum.";
      photoInput.value = "";
      return;
    }
    messageFeedback.textContent = "";
    preview.src = URL.createObjectURL(file);
    previewWrap.classList.remove("is-hidden");
  });

  document.querySelector("#remove-photo").addEventListener("click", () => {
    photoInput.value = "";
    preview.removeAttribute("src");
    previewWrap.classList.add("is-hidden");
  });

  messageForm.addEventListener("submit", async (event) => {
    const form = event.currentTarget;
    event.preventDefault();
    messageFeedback.textContent = "";
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = "Envoi en cours…";
    const data = new FormData();
    data.set("nom", form.querySelector("#visitor-name").value.trim());
    data.set("mot", form.querySelector("#visitor-message").value.trim());
    if (photoInput.files?.[0]) data.set("photo", photoInput.files[0]);
    try {
      const response = await fetch("/api/messages", { method: "POST", body: data });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "L'envoi a échoué.");
      form.reset();
      form.classList.add("is-hidden");
      document.querySelector("#thank-you").classList.remove("is-hidden");
      launchConfetti();
    } catch (error) {
      messageFeedback.textContent = error.message || "Impossible d'envoyer le mot.";
      submit.disabled = false;
      submit.innerHTML = 'Envoyer mon mot <span aria-hidden="true">✦</span>';
    }
  });

  function launchConfetti() {
    /* Les confettis sont des éléments temporaires, sans bibliothèque externe. */
    const colors = ["#9edbff", "#e7d2a4", "#ffffff", "#4d83ec", "#c5eaff"];
    for (let index = 0; index < 72; index += 1) {
      const confetti = document.createElement("i");
      confetti.className = "confetti";
      confetti.style.left = `${Math.random() * 100}vw`;
      confetti.style.backgroundColor = colors[index % colors.length];
      confetti.style.setProperty("--drift", `${Math.random() * 170 - 85}px`);
      confetti.style.animationDelay = `${Math.random() * 0.55}s`;
      document.body.append(confetti);
      window.setTimeout(() => confetti.remove(), 3400);
    }
  }

  musicToggles.forEach((button) => button.addEventListener("click", toggleAmbientMusic));
  ambientAudio?.addEventListener("play", () => updateMusicControls("playing"));
  ambientAudio?.addEventListener("pause", () => updateMusicControls("paused"));
  ambientAudio?.addEventListener("error", () => updateMusicControls("error"));

  /* L'autoplay démarre avec la cinématique si le navigateur l'autorise. */
  if (ambientAudio && window.SITE_CINEMATIC_ACTIVE) {
    ambientAudio.play()
      .then(() => updateMusicControls("playing"))
      .catch(() => updateMusicControls("blocked"));
  }
})();
