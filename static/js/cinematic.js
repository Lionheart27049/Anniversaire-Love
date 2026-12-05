/* Cinématique canvas autonome : deux orbes, lentille gravitationnelle et collision. */
(() => {
  "use strict";

  /* Durées, couleurs et densités sont regroupées pour rester faciles à ajuster. */
  const CONFIG = {
    duration: 7000,
    fadeDuration: 700,
    colors: { royal: "#3978ff", sky: "#d9f5ff", white: "#ffffff", deep: "#030611" },
    desktopParticles: 310,
    mobileParticles: 105,
    galaxyStars: 720,
    mobileGalaxyStars: 300,
    maxDpr: 1.6,
  };
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const overlay = document.querySelector(".cinematic");
  window.SITE_CINEMATIC_ACTIVE = false;
  if (!overlay) return;

  const pageName = overlay.dataset.cinematicPage || "page";
  const storageKey = `cinematic-seen-${pageName}`;
  function announceFinished() {
    window.dispatchEvent(new Event("site-cinematic-finished"));
  }

  let alreadySeen = false;
  try {
    alreadySeen = sessionStorage.getItem(storageKey) === "1";
    sessionStorage.setItem(storageKey, "1");
  } catch {
    /* L'animation reste utilisable même si le navigateur bloque le stockage de session. */
  }
  if (reducedMotion || alreadySeen) {
    overlay.remove();
    announceFinished();
    return;
  }
  window.SITE_CINEMATIC_ACTIVE = true;

  const canvas = overlay.querySelector("canvas");
  const context = canvas.getContext("2d", { alpha: false });
  const skipButton = overlay.querySelector(".cinematic__skip");
  const isMobile = window.matchMedia("(max-width: 680px)").matches;
  const particleCount = isMobile ? CONFIG.mobileParticles : CONFIG.desktopParticles;
  const starCount = isMobile ? CONFIG.mobileGalaxyStars : CONFIG.galaxyStars;
  const trails = [[], []];
  const particles = [];
  const stars = [];
  let width = 0;
  let height = 0;
  let dpr = 1;
  let startTime = performance.now();
  let animationId = 0;
  let audioContext = null;
  let humGain = null;
  let finished = false;
  let impactPlayed = false;

  /* Les éléments aléatoires sont créés une fois, pas à chaque image. */
  for (let index = 0; index < particleCount; index += 1) {
    particles.push({
      angle: Math.random() * Math.PI * 2,
      radius: 0.12 + Math.random() * 0.52,
      speed: 0.25 + Math.random() * 1.1,
      size: 0.3 + Math.random() * 1.1,
      hue: Math.random() > 0.5 ? 210 : 226,
      escape: 0.12 + Math.random() * 0.9,
    });
  }
  for (let index = 0; index < starCount; index += 1) {
    stars.push({
      x: Math.random(),
      y: Math.random(),
      radius: 0.2 + Math.random() * (isMobile ? 0.55 : 0.75),
      phase: Math.random() * Math.PI * 2,
    });
  }

  function resizeCanvas() {
    /* Le DPR plafonné limite les calculs sur les écrans mobiles haute densité. */
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, CONFIG.maxDpr);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function startOptionalAudio() {
    /* Le navigateur n'ouvre l'audio qu'après un geste explicite de la personne. */
    if (audioContext || !window.AudioContext) return;
    audioContext = new AudioContext();
    const oscillator = audioContext.createOscillator();
    humGain = audioContext.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 48;
    humGain.gain.value = 0;
    oscillator.connect(humGain);
    humGain.connect(audioContext.destination);
    oscillator.start();
    audioContext.resume();
  }

  function playImpact() {
    if (!audioContext || audioContext.state !== "running") return;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(130, audioContext.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(38, audioContext.currentTime + 0.7);
    gain.gain.setValueAtTime(0.18, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + 0.85);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + 0.9);
  }

  function finish() {
    if (finished) return;
    finished = true;
    window.SITE_CINEMATIC_ACTIVE = false;
    cancelAnimationFrame(animationId);
    overlay.classList.add("is-leaving");
    window.setTimeout(() => {
      overlay.remove();
      announceFinished();
    }, CONFIG.fadeDuration);
  }

  function drawBackground(elapsed) {
    context.fillStyle = CONFIG.deep;
    context.fillRect(0, 0, width, height);
    const centerX = width / 2;
    const centerY = height / 2;
    for (const star of stars) {
      const twinkle = 0.18 + (Math.sin(elapsed / 470 + star.phase) + 1) * 0.36;
      context.globalAlpha = twinkle;
      context.fillStyle = "#d5edff";
      context.beginPath();
      context.arc(star.x * width, star.y * height, star.radius, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;
    return { centerX, centerY };
  }

  function orbPosition(seconds, index, centerX, centerY, progress) {
    const phase = seconds * (1.4 + progress * 4.5) + index * Math.PI;
    const scale = Math.min(width, height) * (progress < 0.2 ? 0.29 : 0.22);
    const collapse = progress > 0.78 ? Math.max(0, 1 - (progress - 0.78) / 0.22) : 1;
    const shape = progress < 0.35
      ? Math.sin(phase * 0.5) * 0.55 + 0.45
      : Math.cos(phase * 0.5);
    return {
      x: centerX + Math.cos(phase) * scale * shape * collapse,
      y: centerY + Math.sin(phase) * scale * 0.7 * collapse,
    };
  }

  function drawOrbTrail(point, index, elapsed, progress) {
    const trail = trails[index];
    trail.push(point);
    if (trail.length > (isMobile ? 22 : 34)) trail.shift();
    context.save();
    context.globalCompositeOperation = "lighter";
    if (trail.length > 1) {
      const first = trail[0];
      const last = trail[trail.length - 1];
      const color = index === 0 ? "49, 112, 255" : "193, 237, 255";
      const gradient = context.createLinearGradient(first.x, first.y, last.x, last.y);
      gradient.addColorStop(0, `rgba(${color}, 0.02)`);
      gradient.addColorStop(0.55, `rgba(${color}, 0.3)`);
      gradient.addColorStop(1, `rgba(${color}, 0.78)`);
      context.beginPath();
      context.moveTo(first.x, first.y);
      for (let trailIndex = 1; trailIndex < trail.length - 1; trailIndex += 1) {
        const current = trail[trailIndex];
        const next = trail[trailIndex + 1];
        context.quadraticCurveTo(
          current.x,
          current.y,
          (current.x + next.x) / 2,
          (current.y + next.y) / 2,
        );
      }
      context.lineTo(last.x, last.y);
      context.strokeStyle = gradient;
      context.lineWidth = isMobile ? 3 : 4.5;
      context.lineCap = "round";
      context.lineJoin = "round";
      context.shadowBlur = 18;
      context.shadowColor = index === 0 ? CONFIG.colors.royal : CONFIG.colors.sky;
      context.stroke();
    }
    const pulse = 1 + Math.sin(elapsed / 150) * 0.12;
    const size = (isMobile ? 5 : 7) * pulse;
    const glow = context.createRadialGradient(point.x, point.y, 0, point.x, point.y, size * 5);
    glow.addColorStop(0, index === 0 ? "#ffffff" : "#ffffff");
    glow.addColorStop(0.18, index === 0 ? CONFIG.colors.royal : CONFIG.colors.sky);
    glow.addColorStop(1, "rgba(60, 130, 255, 0)");
    context.fillStyle = glow;
    context.beginPath();
    context.arc(point.x, point.y, size * 5, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = index === 0 ? CONFIG.colors.royal : CONFIG.colors.sky;
    context.beginPath();
    context.arc(point.x, point.y, size, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  function drawBlackHole(centerX, centerY, seconds, intensity) {
    if (intensity <= 0) return;
    const radius = Math.min(width, height) * (isMobile ? 0.085 : 0.075);
    context.save();
    context.translate(centerX, centerY);
    context.globalCompositeOperation = "lighter";
    context.rotate(seconds * 0.65);
    context.strokeStyle = `rgba(117, 190, 255, ${0.42 * intensity})`;
    context.lineWidth = Math.max(1.3, radius * 0.045);
    context.shadowBlur = 22;
    context.shadowColor = "#65bfff";
    context.beginPath();
    context.ellipse(0, 0, radius * 1.55, radius * 0.48, -0.18, 0, Math.PI * 2);
    context.stroke();
    context.rotate(-seconds * 1.1);
    context.strokeStyle = `rgba(220, 244, 255, ${0.85 * intensity})`;
    context.lineWidth = Math.max(1, radius * 0.025);
    context.beginPath();
    context.ellipse(0, 0, radius * 1.16, radius * 0.34, 0.1, 0, Math.PI * 2);
    context.stroke();
    context.globalCompositeOperation = "source-over";
    context.shadowBlur = 0;
    context.fillStyle = `rgba(0, 0, 5, ${intensity})`;
    context.beginPath();
    context.arc(0, 0, radius, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = `rgba(204, 235, 255, ${0.75 * intensity})`;
    context.lineWidth = 1.5;
    context.beginPath();
    context.arc(0, 0, radius * 1.08, 0, Math.PI * 2);
    context.stroke();
    context.restore();
  }

  function drawGalaxy(centerX, centerY, seconds, progress) {
    if (progress < 0.71) return;
    const strength = Math.min(1, (progress - 0.71) * 3.5);
    context.save();
    context.globalCompositeOperation = "lighter";
    context.translate(centerX, centerY);
    context.rotate(seconds * 0.12);
    for (const particle of particles) {
      const angle = particle.angle + seconds * particle.speed * 0.32;
      const spiral = particle.radius * (Math.min(width, height) * 0.48) * strength;
      const x = Math.cos(angle + particle.radius * 4) * spiral;
      const y = Math.sin(angle + particle.radius * 4) * spiral * 0.64;
      context.fillStyle = `hsla(${particle.hue}, 90%, 82%, ${0.2 + particle.escape * 0.55})`;
      context.beginPath();
      context.arc(x, y, particle.size, 0, Math.PI * 2);
      context.fill();
    }
    context.restore();
  }

  function frame(now) {
    if (finished) return;
    const elapsed = now - startTime;
    const seconds = elapsed / 1000;
    const progress = Math.min(1, elapsed / CONFIG.duration);
    const { centerX, centerY } = drawBackground(elapsed);

    /* La lueur de fond monte vers la rencontre et la galaxie s'étend après l'impact. */
    const backdrop = context.createRadialGradient(centerX, centerY, 0, centerX, centerY, Math.max(width, height) * 0.58);
    backdrop.addColorStop(0, `rgba(23, 55, 116, ${0.25 + Math.sin(progress * Math.PI) * 0.22})`);
    backdrop.addColorStop(1, "rgba(3, 6, 17, 0)");
    context.fillStyle = backdrop;
    context.fillRect(0, 0, width, height);

    const holeStrength = Math.max(0, Math.min(1, (progress - 0.56) * 7)) * (progress < 0.8 ? 1 : Math.max(0, 1 - (progress - 0.8) * 8));
    drawBlackHole(centerX, centerY, seconds, holeStrength);
    drawGalaxy(centerX, centerY, seconds, progress);

    for (let index = 0; index < 2; index += 1) {
      const point = orbPosition(seconds, index, centerX, centerY, progress);
      drawOrbTrail(point, index, elapsed, progress);
    }

    /* Le flash marque le contact; une onde circulaire s'étend ensuite dans le cadre. */
    if (progress > 0.785) {
      if (!impactPlayed) {
        impactPlayed = true;
        playImpact();
      }
      const impact = Math.min(1, (progress - 0.785) * 12);
      const fade = progress > 0.88 ? Math.max(0, 1 - (progress - 0.88) * 8) : 1;
      const radius = Math.min(width, height) * impact * 0.78;
      context.save();
      context.globalCompositeOperation = "lighter";
      context.strokeStyle = `rgba(194, 235, 255, ${fade * 0.75})`;
      context.lineWidth = 2 + fade * 7;
      context.shadowBlur = 30;
      context.shadowColor = "#8fcfff";
      context.beginPath();
      context.arc(centerX, centerY, radius, 0, Math.PI * 2);
      context.stroke();
      context.fillStyle = `rgba(211, 240, 255, ${fade * 0.3})`;
      context.fillRect(0, 0, width, height);
      context.restore();
    }

    if (humGain && audioContext) {
      const target = progress < 0.785 ? 0.018 * progress : 0;
      humGain.gain.setTargetAtTime(target, audioContext.currentTime, 0.18);
    }
    if (elapsed >= CONFIG.duration) {
      finish();
      return;
    }
    animationId = requestAnimationFrame(frame);
  }

  function skip() {
    if (finished) return;
    finish();
  }

  resizeCanvas();
  window.addEventListener("resize", resizeCanvas, { passive: true });
  window.addEventListener("pointerdown", startOptionalAudio, { once: true, passive: true });
  skipButton.addEventListener("click", skip);
  animationId = requestAnimationFrame(frame);
})();
