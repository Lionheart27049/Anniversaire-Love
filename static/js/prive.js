/* Vérification serveur de la date, puis présentation animée des souvenirs. */
(() => {
  "use strict";

  const gate = document.querySelector("#date-gate");
  const story = document.querySelector("#love-story");
  const feedback = document.querySelector("#date-feedback");
  const content = document.querySelector("#story-content");
  const dateInput = document.querySelector("#couple-date");
  const introScreen = document.querySelector("#intro-screen");
  const introVideo = document.querySelector("#intro-video");
  const introBackdrop = document.querySelector("#intro-video-backdrop");
  const introFeedback = document.querySelector("#intro-feedback");
  const introAudioToggle = document.querySelector("#intro-audio-toggle");
  const ambientAudio = document.querySelector("#ambient-audio");
  const musicToggles = [...document.querySelectorAll("[data-audio-toggle]")];

  function updateMusicControls(state = "paused") {
    const playing = state === "playing";
    const label = playing
      ? "Mettre la musique en pause"
      : state === "blocked"
        ? "Autoplay bloqué — toucher pour activer la musique"
        : state === "error"
          ? "Lecture impossible — réessayer la musique"
          : "Activer la musique";
    for (const button of musicToggles) {
      button.classList.toggle("is-playing", playing);
      button.setAttribute("aria-label", label);
      button.title = state === "blocked" ? "Touchez pour autoriser la lecture audio." : "";
      const text = button.querySelector("[data-music-label]");
      if (text) text.textContent = playing ? "Pause musique" : state === "error" ? "Lecture impossible" : "Activer la musique";
    }
  }

  function stopAmbientMusic() {
    if (!ambientAudio) return;
    ambientAudio.pause();
    ambientAudio.currentTime = 0;
    updateMusicControls();
  }

  async function toggleAmbientMusic() {
    if (!ambientAudio) return;
    try {
      if (ambientAudio.paused) {
        await ambientAudio.play();
        updateMusicControls("playing");
      } else {
        ambientAudio.pause();
        updateMusicControls();
      }
    } catch {
      updateMusicControls("error");
    }
  }

  function reportIntroError(error) {
    if (!introFeedback) return;
    introFeedback.textContent = error?.name === "NotAllowedError"
      ? "La lecture est bloquée. Utilise les commandes de la vidéo pour réessayer."
      : "La vidéo n'a pas pu démarrer. Vérifie le fichier intro.mp4.";
  }

  function startIntroBackdrop() {
    if (!introVideo || !introBackdrop) return;
    introBackdrop.currentTime = introVideo.currentTime;
    introBackdrop.play().catch((error) => {
      introScreen.classList.add("intro-screen--backdrop-error");
      console.error("La vidéo floutée d'arrière-plan ne peut pas être lue.", error);
    });
  }

  function synchronizeIntroBackdrop() {
    if (!introVideo || !introBackdrop || introBackdrop.seeking) return;
    if (Math.abs(introBackdrop.currentTime - introVideo.currentTime) > 0.35) {
      introBackdrop.currentTime = introVideo.currentTime;
    }
  }

  function showDateGate() {
    introVideo?.pause();
    introBackdrop?.pause();
    stopAmbientMusic();
    if (!introScreen) {
      gate.classList.remove("is-hidden");
      return;
    }
    introScreen.classList.add("is-leaving");
    window.setTimeout(() => {
      introScreen.classList.add("is-hidden");
      gate.classList.remove("is-hidden");
    }, 550);
  }

  function startPrivateIntroduction() {
    if (!introScreen || !introVideo) {
      stopAmbientMusic();
      gate.classList.remove("is-hidden");
      return;
    }
    introScreen.classList.remove("is-hidden");
    introVideo.muted = true;
    introVideo.volume = 1;
    introVideo.play().then(() => {
      if (introFeedback) introFeedback.textContent = "";
      stopAmbientMusic();
    }).catch(reportIntroError);
  }

  if (window.SITE_CINEMATIC_ACTIVE) {
    window.addEventListener("site-cinematic-finished", startPrivateIntroduction, { once: true });
  } else {
    startPrivateIntroduction();
  }

  musicToggles.forEach((button) => button.addEventListener("click", toggleAmbientMusic));
  ambientAudio?.addEventListener("play", () => updateMusicControls("playing"));
  ambientAudio?.addEventListener("pause", () => updateMusicControls());
  ambientAudio?.addEventListener("error", () => updateMusicControls("error"));
  if (ambientAudio && window.SITE_CINEMATIC_ACTIVE) {
    ambientAudio.play()
      .then(() => updateMusicControls("playing"))
      .catch(() => updateMusicControls("blocked"));
  }

  introVideo?.addEventListener("play", startIntroBackdrop);
  introVideo?.addEventListener("timeupdate", synchronizeIntroBackdrop);
  introVideo?.addEventListener("seeking", synchronizeIntroBackdrop);
  introVideo?.addEventListener("pause", () => introBackdrop?.pause());
  introVideo?.addEventListener("ended", showDateGate);
  introVideo?.addEventListener("error", () => reportIntroError(new Error("Fichier vidéo indisponible")));
  introAudioToggle?.addEventListener("click", () => {
    if (!introVideo) return;
    introVideo.muted = !introVideo.muted;
    introVideo.volume = 1;
    introAudioToggle.textContent = introVideo.muted ? "Activer le son" : "Couper le son";
    introAudioToggle.setAttribute(
      "aria-label",
      introVideo.muted ? "Activer le son de la vidéo" : "Couper le son de la vidéo",
    );
    if (introVideo.paused) introVideo.play().catch(reportIntroError);
  });
  document.querySelector("#intro-skip")?.addEventListener("click", showDateGate);

  function addFloatingHearts() {
    /* Les cœurs restent décoratifs et non interactifs derrière le contenu. */
    for (let index = 0; index < 12; index += 1) {
      const heart = document.createElement("span");
      heart.className = "ambient-heart";
      heart.textContent = index % 2 ? "✦" : "♡";
      heart.setAttribute("aria-hidden", "true");
      heart.style.setProperty("--left", `${Math.random() * 100}vw`);
      heart.style.setProperty("--size", `${0.8 + Math.random() * 1.5}rem`);
      heart.style.setProperty("--duration", `${13 + Math.random() * 14}s`);
      heart.style.setProperty("--delay", `${-Math.random() * 24}s`);
      document.body.append(heart);
    }
  }

  function makeCard(item, index) {
    const card = document.createElement("article");
    card.className = "story-card";
    const title = document.createElement("h2");
    title.textContent = item.titre;
    card.append(title);
    if (item.type === "texte") {
      const text = document.createElement("p");
      text.className = "story-card__text is-typing";
      text.textContent = "";
      card.append(text);
      window.setTimeout(() => typeText(text, item.texte || ""), 260 + index * 190);
    } else if (item.type === "chanson" && item.fichier_url) {
      const audio = document.createElement("audio");
      audio.src = item.fichier_url;
      audio.preload = "none";
      audio.controls = true;
      audio.setAttribute("aria-label", `Écouter ${item.titre}`);
      card.append(audio);
      const playButton = document.createElement("button");
      playButton.type = "button";
      playButton.className = "button button--glass audio-player-button";
      playButton.textContent = "Écouter ♫";
      playButton.addEventListener("click", async () => {
        try {
          if (audio.paused) {
            await audio.play();
            playButton.textContent = "Mettre en pause";
          } else {
            audio.pause();
            playButton.textContent = "Écouter ♫";
          }
        } catch {
          playButton.textContent = "Lecture impossible";
        }
      });
      audio.addEventListener("ended", () => { playButton.textContent = "Écouter ♫"; });
      card.append(playButton);
    } else if (item.type === "video" && item.fichier_url) {
      const video = document.createElement("video");
      video.src = item.fichier_url;
      video.controls = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.setAttribute("aria-label", item.titre);
      card.append(video);
    }
    return card;
  }

  function typeText(element, text) {
    /* L'écriture progressive n'injecte jamais le texte comme balisage HTML. */
    let position = 0;
    const step = () => {
      const count = text.length > 700 ? 4 : 2;
      element.textContent = text.slice(0, position);
      position += count;
      if (position <= text.length) {
        window.setTimeout(step, 28);
      } else {
        element.classList.remove("is-typing");
      }
    };
    step();
  }

  function revealCards() {
    const cards = [...content.querySelectorAll(".story-card")];
    if (!("IntersectionObserver" in window)) {
      cards.forEach((card) => card.classList.add("is-visible"));
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      }
    }, { threshold: 0.12 });
    cards.forEach((card) => observer.observe(card));
  }

  document.querySelector("#date-form").addEventListener("submit", async (event) => {
    const form = event.currentTarget;
    event.preventDefault();
    feedback.textContent = "";
    const submit = form.querySelector('button[type="submit"]');
    const date = form.querySelector("#couple-date").value.trim();
    if (!/^\d{2}\/\d{2}\/(?:\d{2}|\d{4})$/.test(date)) {
      feedback.textContent = "Écris la date au format JJ/MM/AA ou JJ/MM/AAAA.";
      return;
    }
    submit.disabled = true;
    try {
      const response = await fetch("/api/prive/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "La date n'a pas pu être vérifiée.");
      const dataResponse = await fetch("/api/prive/contenus");
      const data = await dataResponse.json();
      if (!dataResponse.ok) throw new Error(data.error || "Les souvenirs n'ont pas pu être chargés.");
      gate.classList.add("is-hidden");
      story.classList.remove("is-hidden");
      content.replaceChildren();
      if (!data.contenus.length) {
        const empty = document.createElement("p");
        empty.className = "scroll-credit";
        empty.textContent = "Notre histoire s'écrit encore…";
        content.append(empty);
      } else {
        data.contenus.forEach((item, index) => content.append(makeCard(item, index)));
        revealCards();
      }
      form.reset();
      addFloatingHearts();
    } catch (error) {
      feedback.textContent = error.message || "Une erreur est survenue.";
    } finally {
      submit.disabled = false;
    }
  });

  dateInput.addEventListener("input", () => {
    dateInput.value = dateInput.value.replace(/[^\d/]/g, "").slice(0, 10);
  });
})();
