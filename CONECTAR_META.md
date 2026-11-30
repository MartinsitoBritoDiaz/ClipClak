# Conectar Instagram y Facebook para publicar solo

Mientras esto no esté hecho, el panel funciona en **modo manual**: en el dashboard (http://localhost:4181/dashboard) cada clip tiene **Descargar** y **Copiar texto IG / FB / TikTok**, y tú subes.

Cuando lo conectes, el panel publica **solo lo que apruebes** en el dashboard ("Aprobar para publicar"), como **Reel** en Instagram y en tu página de Facebook, **uno cada 50 min** (configurable) y solo en el horario que pongas.

> Nunca pegues el token en un chat ni lo mandes por mensaje. Va solo en el archivo `.env` de esta carpeta.

## 1. Cuentas (5 min)
1. Instagram → Configuración → **Cambiar a cuenta profesional** (Creador o Empresa).
2. En tu **página de Facebook** → Configuración → Cuentas vinculadas → **vincula ese Instagram**.

## 2. App de Meta (15 min)
1. Entra a **developers.facebook.com** con la cuenta que administra la página → **Mis apps → Crear app**.
2. En la lista de casos de uso marca **dos**:
   - **Manage messaging & content on Instagram** (Instagram).
   - **Manage everything on your Page** (página de Facebook).
   (Si Meta dice que no se pueden combinar, avísale a Claude.)
3. Cuando el caso de uso de Instagram pregunte cómo configurarlo, elige **API setup with Facebook login** (NO «with Instagram login»: el panel publica en Instagram con el token de tu página).
4. En cada caso de uso → **Customize / Permissions**, agrega: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`.
5. Deja la app en **modo desarrollo** y no envíes nada a revisión: como la app y las cuentas son tuyas, los permisos funcionan igual.

## 3. Token de página (10 min)
1. Abre el **Explorador de la API Graph** (developers.facebook.com/tools/explorer), elige tu app.
2. En **Permisos** marca: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish` → **Generate Access Token** y acepta.
3. Cambia el token corto por uno **de larga duración** con el **Depurador de tokens** (developers.facebook.com/tools/debug/accesstoken) → "Extend Access Token".
4. En el Explorador, con ese token, consulta `me/accounts`: copia el **id** de tu página y su **access_token** (ese es el **token de página**, el que va en `.env`).
5. Consulta `<ID_DE_LA_PÁGINA>?fields=instagram_business_account`: el **id** que sale es tu `META_IG_USER_ID`.

## 4. Llenar `.env` (2 min)
1. En esta carpeta, copia `.env.example` como `.env`.
2. Llena `META_PAGE_ID`, `META_IG_USER_ID`, `META_PAGE_TOKEN`.
3. En la Terminal: `node scripts/publicar-meta.mjs --probar` → debe decir el nombre de tu página y tu @ de Instagram. (O en el dashboard: **Probar conexión**).

## 5. Encender
- En `.env` pon `PUBLICACION_AUTOMATICA=si` y reinicia el panel (`./ABRIR_PANEL.command --apagar` y ábrelo otra vez).
- Ajusta si quieres: `PUBLICAR_CADA_MIN=50`, `PUBLICAR_HORARIO=08-24`, `PUBLICAR_REDES=instagram,facebook`.
- Para publicar un clip ya (sin esperar turno): `node scripts/publicar-meta.mjs c0011`.

## Antes de aprobar un clip
- Míralo completo: que el título diga lo que pasa, nada íntimo, de salud, de menores, ni burlas por raza o físico.
- Evita los que tengan **música** de fondo: son los que más reclamos de derechos reciben.
- El contenido es de Alofoke Media Group: el crédito ya va en el texto y en el video, pero lo más seguro es **pedir permiso o alianza**. Muchos reclamos pueden tumbar la página entera.

## Si algo falla
- El dashboard muestra el error debajo del clip; se reintenta hasta 3 veces y luego queda en «error» (puedes quitarlo y aprobarlo otra vez).
- **Token vencido / sin permisos**: genera uno nuevo (paso 3) y reemplázalo en `.env`.
- Meta cambia su API cada pocos meses: si un paso de la subida deja de funcionar, sube `META_GRAPH_VERSION` a la versión actual y avísale a Claude.
- TikTok: su API de publicación exige una auditoría de la app (semanas) y mientras tanto publica en privado; por eso aquí TikTok es manual (botón **Copiar texto TikTok**).
