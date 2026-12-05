/* Tableau d'administration : toutes les routes de données exigent la session. */
(() => {
  "use strict";

  const login = document.querySelector("#admin-login");
  const dashboard = document.querySelector("#admin-dashboard");
  const loginFeedback = document.querySelector("#login-feedback");
  const contentKind = document.querySelector("#content-kind");
  const contentTextField = document.querySelector("#content-text-field");
  const contentFileField = document.querySelector("#content-file-field");
  const fileInput = document.querySelector("#content-file");
  const fileHelp = document.querySelector("#file-help");

  async function requestJson(url, options = {}) {
    const response = await fetch(url, options);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "La requête a échoué.");
    return result;
  }

  function showFeedback(element, message) {
    element.textContent = message;
  }

  async function loadMessages() {
    const result = await requestJson("/api/admin/messages");
    document.querySelector("#visitor-count").textContent =
      `${result.total} ${result.total === 1 ? "visiteur" : "visiteurs"}`;
    const list = document.querySelector("#visitor-list");
    list.replaceChildren();
    if (!result.messages.length) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = "Les petits mots apparaîtront ici.";
      list.append(empty);
      return;
    }
    for (const message of result.messages) {
      const card = document.createElement("article");
      card.className = "visitor-card";
      const image = message.photo_url ? document.createElement("img") : document.createElement("div");
      if (message.photo_url) {
        image.src = message.photo_url;
        image.alt = `Photo envoyée par ${message.nom}`;
      } else {
        image.className = "visitor-card__placeholder";
        image.textContent = "✧";
        image.setAttribute("aria-hidden", "true");
      }
      const details = document.createElement("div");
      const name = document.createElement("h3");
      name.textContent = message.nom;
      const time = document.createElement("time");
      time.dateTime = message.date;
      const parsed = new Date(message.date);
      time.textContent = Number.isNaN(parsed.getTime()) ? "" : parsed.toLocaleString("fr-FR");
      const text = document.createElement("p");
      /* textContent encode les mots reçus et empêche leur interprétation comme HTML. */
      text.textContent = message.mot;
      details.append(name, time, text);
      card.append(image, details);
      list.append(card);
    }
  }

  document.querySelector("#admin-login-form").addEventListener("submit", async (event) => {
    const form = event.currentTarget;
    event.preventDefault();
    showFeedback(loginFeedback, "");
    const button = form.querySelector('button[type="submit"]');
    const code = form.querySelector("#admin-code").value;
    button.disabled = true;
    try {
      await requestJson("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
    } catch (error) {
      showFeedback(loginFeedback, error.message);
      return;
    } finally {
      button.disabled = false;
    }

    form.reset();
    login.classList.add("is-hidden");
    dashboard.classList.remove("is-hidden");
    try {
      await loadMessages();
    } catch (error) {
      const list = document.querySelector("#visitor-list");
      const message = document.createElement("p");
      message.className = "form-feedback";
      message.textContent = error.message;
      list.replaceChildren(message);
    }
  });

  document.querySelector("#admin-logout").addEventListener("click", async () => {
    try {
      await requestJson("/api/admin/logout", { method: "POST" });
      dashboard.classList.add("is-hidden");
      login.classList.remove("is-hidden");
      document.querySelector("#admin-code").value = "";
    } catch (error) {
      window.alert(error.message);
    }
  });

  function updateContentFields() {
    const kind = contentKind.value;
    const needsFile = kind === "chanson" || kind === "video";
    contentTextField.classList.toggle("is-hidden", needsFile);
    contentFileField.classList.toggle("is-hidden", !needsFile);
    fileInput.accept = kind === "chanson" ? "audio/mpeg,.mp3" : "video/mp4,.mp4";
    fileInput.required = needsFile;
    fileHelp.textContent = kind === "chanson" ? "MP3 uniquement · 20 Mo maximum." : "MP4 uniquement · 100 Mo maximum.";
  }
  contentKind.addEventListener("change", updateContentFields);
  updateContentFields();

  document.querySelector("#content-form").addEventListener("submit", async (event) => {
    const form = event.currentTarget;
    event.preventDefault();
    const feedback = document.querySelector("#content-feedback");
    showFeedback(feedback, "");
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await requestJson("/api/admin/contenus", {
        method: "POST",
        body: new FormData(form),
      });
      form.reset();
      updateContentFields();
      showFeedback(feedback, "Contenu enregistré avec succès.");
    } catch (error) {
      showFeedback(feedback, error.message);
    } finally {
      button.disabled = false;
    }
  });
})();
