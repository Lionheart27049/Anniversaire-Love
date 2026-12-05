"""Serveur Flask du site d'anniversaire, avec stockage Supabase."""

import hmac
import io
import os
import secrets
import threading
import time
import uuid
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from functools import wraps
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request, session, url_for
from PIL import Image, ImageOps, UnidentifiedImageError
from supabase import create_client

load_dotenv()

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "static" / "assets"
BUCKET = os.getenv("SUPABASE_BUCKET", "anniversaire")
MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_AUDIO_BYTES = 20 * 1024 * 1024
MAX_VIDEO_BYTES = 100 * 1024 * 1024
STATIC_MEDIA_VERSION = "prive-intro-5"
LOGIN_MAX_ATTEMPTS = 5
LOGIN_LOCK_SECONDS = 15 * 60

app = Flask(__name__)
app.config.update(
    SECRET_KEY=os.getenv("FLASK_SECRET_KEY") or secrets.token_hex(32),
    MAX_CONTENT_LENGTH=110 * 1024 * 1024,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=os.getenv("FLASK_ENV") == "production",
    PERMANENT_SESSION_LIFETIME=timedelta(hours=8),
)

# Le verrou protège le compteur des échecs de connexion dans un processus Render.
login_failures = defaultdict(list)
login_lock = threading.Lock()


class SupabaseConfigurationError(RuntimeError):
    """Signale une configuration Supabase absente sans masquer les autres erreurs."""


def supabase_client():
    """Crée le client seulement lorsqu'une route a réellement besoin de Supabase."""
    url = os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise SupabaseConfigurationError("Les variables Supabase ne sont pas configurées.")
    return create_client(url, key)


def admin_required(function):
    """Réserve une route API aux sessions d'administration valides."""
    @wraps(function)
    def wrapped(*args, **kwargs):
        if not session.get("is_admin"):
            return jsonify(error="Connexion administrateur requise."), 401
        return function(*args, **kwargs)
    return wrapped


def private_required(function):
    """Réserve une route API aux visiteurs ayant validé la date privée."""
    @wraps(function)
    def wrapped(*args, **kwargs):
        if not session.get("private_access"):
            return jsonify(error="Valide d'abord la date privée."), 401
        return function(*args, **kwargs)
    return wrapped


def upload_to_bucket(client, filename, content, content_type):
    """Envoie des octets validés dans le bucket privé et renvoie leur chemin."""
    storage_path = f"{uuid.uuid4().hex}/{filename}"
    client.storage.from_(BUCKET).upload(
        storage_path,
        content,
        file_options={"content-type": content_type, "upsert": "false"},
    )
    return storage_path


def signed_file_url(client, storage_path):
    """Crée une URL temporaire pour un fichier qui reste dans un bucket privé."""
    result = client.storage.from_(BUCKET).create_signed_url(storage_path, 3600)
    if isinstance(result, dict):
        return result.get("signedURL") or result.get("signedUrl")
    return getattr(result, "signed_url", None)


def read_photo(upload):
    """Valide, réoriente et compresse une photo avant son stockage."""
    if not upload or upload.mimetype not in {"image/jpeg", "image/png", "image/webp"}:
        raise ValueError("Choisis une image JPG, PNG ou WebP.")
    raw = upload.read(MAX_IMAGE_BYTES + 1)
    if len(raw) > MAX_IMAGE_BYTES:
        raise ValueError("La photo doit faire 8 Mo maximum.")
    try:
        with Image.open(io.BytesIO(raw)) as original:
            original.verify()
        with Image.open(io.BytesIO(raw)) as original:
            image = ImageOps.exif_transpose(original).convert("RGB")
            image.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
            output = io.BytesIO()
            image.save(output, format="WEBP", quality=82, method=6)
            return output.getvalue()
    except (UnidentifiedImageError, OSError) as exc:
        raise ValueError("Le fichier envoyé n'est pas une image valide.") from exc


def read_content_file(upload, kind):
    """Valide le type et la taille d'un MP3 ou MP4 avant son stockage."""
    if not upload or not upload.filename:
        raise ValueError("Sélectionne un fichier à envoyer.")
    extension = Path(upload.filename).suffix.lower()
    if kind == "chanson":
        if extension != ".mp3" or upload.mimetype not in {"audio/mpeg", "audio/mp3"}:
            raise ValueError("La chanson doit être un fichier MP3.")
        raw = upload.read(MAX_AUDIO_BYTES + 1)
        if len(raw) > MAX_AUDIO_BYTES:
            raise ValueError("Le fichier MP3 doit faire 20 Mo maximum.")
        if not (raw.startswith(b"ID3") or (len(raw) > 1 and raw[0] == 0xFF and raw[1] & 0xE0 == 0xE0)):
            raise ValueError("Le contenu du fichier ne semble pas être un MP3 valide.")
        return raw, "audio/mpeg", "mp3"
    if kind == "video":
        if extension != ".mp4" or upload.mimetype != "video/mp4":
            raise ValueError("La vidéo doit être un fichier MP4.")
        raw = upload.read(MAX_VIDEO_BYTES + 1)
        if len(raw) > MAX_VIDEO_BYTES:
            raise ValueError("La vidéo doit faire 100 Mo maximum.")
        if len(raw) < 12 or raw[4:8] != b"ftyp":
            raise ValueError("Le contenu du fichier ne semble pas être un MP4 valide.")
        return raw, "video/mp4", "mp4"
    raise ValueError("Type de contenu non pris en charge.")


def normalized_date(value):
    """Normalise une date saisie au format français ou ISO."""
    for pattern in ("%d/%m/%y", "%d/%m/%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(value.strip(), pattern).date()
        except ValueError:
            continue
    return None


def configured_couple_date():
    """Lit la date uniquement depuis l'environnement."""
    configured = os.getenv("COUPLE_DATE", "")
    return normalized_date(configured) if configured else None


def safe_text(value, maximum):
    """Nettoie et limite un champ; l'interface l'insère toujours comme texte brut."""
    return (value or "").strip()[:maximum]


@app.get("/")
def home():
    """Affiche l'accueil public et indique les médias locaux facultatifs."""
    return render_template(
        "index.html",
        intro_video=intro_video_url(),
        has_music=(ASSETS / "musique.mp3").is_file(),
        static_media_version=STATIC_MEDIA_VERSION,
    )


def intro_video_url():
    """Renvoie le lien configuré ou la vidéo d'introduction locale versionnée."""
    configured_url = os.getenv("INTRO_VIDEO_URL", "").strip()
    if configured_url:
        return configured_url
    if (ASSETS / "intro.mp4").is_file():
        return url_for(
            "static",
            filename="assets/intro.mp4",
            v=STATIC_MEDIA_VERSION,
        )
    return ""


@app.get("/admin")
def admin_page():
    """Affiche l'écran administrateur; les données restent protégées par API."""
    return render_template("admin.html")


@app.get("/prive")
def private_page():
    """Affiche l'écran privé avec la même introduction média que l'accueil."""
    return render_template(
        "prive.html",
        intro_video=intro_video_url(),
        has_music=(ASSETS / "musique.mp3").is_file(),
        static_media_version=STATIC_MEDIA_VERSION,
    )


@app.post("/api/messages")
def create_message():
    """Enregistre le mot public et la photo facultative."""
    visitor = safe_text(request.form.get("nom"), 80)
    message = safe_text(request.form.get("mot"), 5000)
    if not visitor or not message:
        return jsonify(error="Ajoute ton prénom et un petit mot."), 400

    client = supabase_client()
    photo_path = None
    photo = request.files.get("photo")
    if photo and photo.filename:
        try:
            photo_bytes = read_photo(photo)
        except ValueError as exc:
            return jsonify(error=str(exc)), 400
        photo_path = upload_to_bucket(client, "souvenir.webp", photo_bytes, "image/webp")

    client.table("messages").insert({
        "nom": visitor,
        "mot": message,
        "photo_url": photo_path,
        "date": datetime.now(timezone.utc).isoformat(),
    }).execute()
    return jsonify(message="Merci, ton mot a bien été transmis."), 201


@app.post("/api/admin/login")
def admin_login():
    """Vérifie le code côté serveur et bloque temporairement les abus."""
    configured_code = os.getenv("ADMIN_CODE")
    if not configured_code:
        return jsonify(error="Le code administrateur n'est pas configuré."), 503

    address = request.remote_addr or "inconnu"
    now = time.monotonic()
    with login_lock:
        recent = [stamp for stamp in login_failures[address] if now - stamp < LOGIN_LOCK_SECONDS]
        login_failures[address] = recent
        if len(recent) >= LOGIN_MAX_ATTEMPTS:
            return jsonify(error="Trop d'essais. Réessaie dans 15 minutes."), 429

    supplied = request.get_json(silent=True) or {}
    code = supplied.get("code", "")
    if not isinstance(code, str) or not hmac.compare_digest(code, configured_code):
        with login_lock:
            login_failures[address].append(now)
        return jsonify(error="Ce code ne correspond pas."), 401

    with login_lock:
        login_failures.pop(address, None)
    session.clear()
    session["is_admin"] = True
    session.permanent = True
    return jsonify(message="Connexion réussie.")


@app.post("/api/admin/logout")
@admin_required
def admin_logout():
    """Ferme la session d'administration."""
    session.clear()
    return jsonify(message="Déconnexion réussie.")


@app.get("/api/admin/messages")
@admin_required
def admin_messages():
    """Renvoie le bilan et génère des URL signées pour les photos."""
    client = supabase_client()
    rows = client.table("messages").select("*").order("date", desc=True).execute().data or []
    for row in rows:
        row["photo_url"] = signed_file_url(client, row["photo_url"]) if row.get("photo_url") else None
    return jsonify(total=len(rows), messages=rows)


@app.post("/api/admin/contenus")
@admin_required
def create_content():
    """Stocke un texte, une chanson ou une vidéo depuis l'espace administrateur."""
    kind = request.form.get("type", "")
    title = safe_text(request.form.get("titre"), 160)
    if not title:
        return jsonify(error="Le titre est obligatoire."), 400

    text = safe_text(request.form.get("texte"), 50000)
    file_path = None
    if kind == "texte":
        if not text:
            return jsonify(error="Le texte ne peut pas être vide."), 400
    elif kind in {"chanson", "video"}:
        upload = request.files.get("fichier")
        try:
            raw, content_type, extension = read_content_file(upload, kind)
        except ValueError as exc:
            return jsonify(error=str(exc)), 400
        file_path = upload_to_bucket(
            supabase_client(),
            f"{kind}.{extension}",
            raw,
            content_type,
        )
    else:
        return jsonify(error="Choisis un type de contenu valide."), 400

    client = supabase_client()
    client.table("contenus").insert({
        "type": kind,
        "titre": title,
        "texte": text or None,
        "fichier_url": file_path,
        "date": datetime.now(timezone.utc).isoformat(),
    }).execute()
    return jsonify(message="Le contenu a bien été ajouté."), 201


@app.post("/api/prive/verify")
def verify_private_date():
    """Ouvre l'accès privé après vérification serveur de la date."""
    supplied = request.get_json(silent=True) or {}
    value = supplied.get("date", "")
    expected = configured_couple_date()
    received = normalized_date(value) if isinstance(value, str) else None
    if expected is None:
        return jsonify(error="La date privée n'est pas configurée sur le serveur."), 503
    if received is None or received != expected:
        return jsonify(error="Ce n'est pas encore la bonne date, mon cœur. Réessaie doucement."), 401
    session["private_access"] = True
    session.permanent = True
    return jsonify(message="La porte du souvenir s'ouvre.")


@app.get("/api/prive/contenus")
@private_required
def private_contents():
    """Renvoie les contenus réservés avec des liens temporaires de lecture."""
    client = supabase_client()
    rows = client.table("contenus").select("*").order("date", desc=True).execute().data or []
    for row in rows:
        if row.get("fichier_url"):
            row["fichier_url"] = signed_file_url(client, row["fichier_url"])
    return jsonify(contenus=rows)


@app.errorhandler(413)
def request_too_large(_error):
    """Retourne une erreur explicite quand une requête dépasse la limite globale."""
    return jsonify(error="Le fichier envoyé est trop volumineux."), 413


@app.errorhandler(SupabaseConfigurationError)
def missing_supabase_configuration(error):
    """Explique clairement qu'il manque la configuration du service de stockage."""
    app.logger.error("%s", error)
    return jsonify(error=str(error)), 503


if __name__ == "__main__":
    app.run(debug=os.getenv("FLASK_DEBUG") == "1")
