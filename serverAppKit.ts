import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { Request, Response } from 'express';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function sanitizeTargetUrl(raw: unknown, fallbackOrigin: string): string {
  const candidate = typeof raw === 'string' && raw.trim() ? raw.trim() : fallbackOrigin;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return fallbackOrigin;
    }
    return parsed.origin;
  } catch {
    return fallbackOrigin;
  }
}

export function getRequestOrigin(req: Request): string {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000')
    .split(',')[0]
    .trim();
  return `${proto === 'http' ? 'http' : 'https'}://${host}`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeJavaString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, '');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildTwaManifest(targetOrigin: string) {
  const safeHost = new URL(targetOrigin).host.replace(/[^a-zA-Z0-9.-]/g, '').split(':')[0];
  return {
    packageId: 'app.nexus.ai.assistant',
    host: safeHost,
    name: 'Nexus',
    launcherName: 'Nexus',
    display: 'standalone',
    themeColor: '#1E40AF',
    themeColorDark: '#0E0F12',
    navigationColor: '#FFFFFF',
    navigationColorDark: '#0E0F12',
    navigationDividerColor: '#E5E5E0',
    navigationDividerColorDark: '#262930',
    backgroundColor: '#FDFCFB',
    enableNotifications: false,
    startUrl: '/',
    iconUrl: `${targetOrigin}/pwa-512x512.png`,
    maskableIconUrl: `${targetOrigin}/pwa-maskable-512x512.png`,
    splashScreenFadeOutDuration: 300,
    signingKey: {
      path: './android.keystore',
      alias: 'nexus-key',
    },
    appVersionName: '1.0.0',
    appVersionCode: 1,
    shortcuts: [],
    generatorApp: 'bubblewrap-cli',
    webManifestUrl: `${targetOrigin}/manifest.webmanifest`,
    fallbackType: 'customtabs',
    features: {},
    orientation: 'portrait',
    isChromeOSOnly: false,
    isMetaQuest: false,
    fullScopeUrl: `${targetOrigin}/`,
  };
}

export function handleTwaManifestDownload(req: Request, res: Response): void {
  const origin = sanitizeTargetUrl(req.query.url, getRequestOrigin(req));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="twa-manifest.json"');
  res.send(JSON.stringify(buildTwaManifest(origin), null, 2));
}

export function handleLauncherDownload(req: Request, res: Response): void {
  const origin = sanitizeTargetUrl(req.query.url, getRequestOrigin(req));
  const safeOriginHtml = escapeHtml(origin);
  const safeOriginJs = JSON.stringify(origin);

  const coverPath = path.resolve(__dirname, 'public', 'nexus-cover.png');
  let coverDataUri = '';
  try {
    if (fs.existsSync(coverPath)) {
      coverDataUri = `data:image/png;base64,${fs.readFileSync(coverPath).toString('base64')}`;
    }
  } catch {
    coverDataUri = '';
  }

  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Nexus — Acceso Móvil</title>
  <meta name="theme-color" content="#1E40AF" />
  ${coverDataUri ? `<link rel="icon" type="image/png" href="${coverDataUri}" />` : ''}
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #FDFCFB;
      color: #141413;
      min-height: 100dvh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .card {
      width: 100%;
      max-width: 400px;
      background: #FFFFFF;
      border: 1px solid #E5E5E0;
      border-radius: 20px;
      padding: 28px 24px;
      text-align: center;
    }
    .cover {
      width: 120px;
      height: 120px;
      border-radius: 24px;
      object-fit: cover;
      border: 1px solid #E5E5E0;
      margin: 0 auto 18px;
      display: block;
    }
    h1 { font-size: 22px; font-weight: 700; margin-bottom: 6px; letter-spacing: -0.02em; }
    p { font-size: 13.5px; color: #5A5A55; line-height: 1.5; margin-bottom: 20px; }
    .btn {
      display: block;
      width: 100%;
      background: #1E40AF;
      color: #FFFFFF;
      text-decoration: none;
      font-weight: 600;
      font-size: 14px;
      padding: 12px 16px;
      border-radius: 12px;
      margin-bottom: 10px;
      border: none;
      cursor: pointer;
    }
    .btn:hover { background: #1E3A8A; }
    .btn-sec {
      background: #F7F7F5;
      color: #141413;
      border: 1px solid #E5E5E0;
    }
    .url-box {
      font-family: ui-monospace, SFMono-Regular, monospace;
      font-size: 11px;
      background: #F7F7F5;
      border: 1px solid #E5E5E0;
      border-radius: 10px;
      padding: 10px;
      word-break: break-all;
      color: #3A3A36;
      margin-top: 12px;
    }
    .msg { font-size: 12px; color: #15803D; margin-top: 8px; min-height: 16px; }
  </style>
</head>
<body>
  <main class="card">
    ${coverDataUri ? `<img class="cover" src="${coverDataUri}" alt="Portada Nexus" />` : ''}
    <h1>Nexus</h1>
    <p>Tu centro de inteligencias artificiales especializadas, voz, memoria y colaboración colectiva.</p>
    <a class="btn" id="openBtn" href="${safeOriginHtml}" rel="noopener noreferrer">Abrir Nexus ahora</a>
    <button class="btn btn-sec" type="button" id="copyBtn">Copiar dirección</button>
    <div class="url-box" id="urlBox">${safeOriginHtml}</div>
    <div class="msg" id="msg"></div>
  </main>
  <script>
    var TARGET = ${safeOriginJs};
    document.getElementById('copyBtn').addEventListener('click', function () {
      var msg = document.getElementById('msg');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(TARGET).then(function () {
          msg.textContent = 'Dirección copiada.';
        }).catch(fallbackCopy);
      } else {
        fallbackCopy();
      }
      function fallbackCopy() {
        var ta = document.createElement('textarea');
        ta.value = TARGET;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand('copy');
          msg.textContent = 'Dirección copiada.';
        } catch (e) {
          msg.textContent = 'Selecciona y copia la dirección de arriba.';
        }
        document.body.removeChild(ta);
      }
    });
  </script>
</body>
</html>`;

  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="Nexus-Acceso-Movil.html"');
  res.send(html);
}

export async function handleAndroidKitDownload(req: Request, res: Response): Promise<void> {
  const origin = sanitizeTargetUrl(req.query.url, getRequestOrigin(req));
  const safeXmlUrl = escapeXml(origin);
  const safeJavaUrl = escapeJavaString(origin);
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-apk-'));
  const zipPath = path.join(tmpRoot, 'nexus-android-apk.zip');

  try {
    const projectDir = path.join(tmpRoot, 'nexus-android-apk');
    const dirs = [
      path.join(projectDir, 'app/src/main/java/app/nexus/ai/assistant'),
      path.join(projectDir, 'app/src/main/res/layout'),
      path.join(projectDir, 'app/src/main/res/values'),
      path.join(projectDir, 'app/src/main/res/drawable'),
      path.join(projectDir, 'app/src/main/res/mipmap-hdpi'),
      path.join(projectDir, 'app/src/main/res/mipmap-xhdpi'),
      path.join(projectDir, 'app/src/main/res/mipmap-xxhdpi'),
      path.join(projectDir, 'app/src/main/res/mipmap-xxxhdpi'),
      path.join(projectDir, '.github/workflows'),
    ];
    for (const d of dirs) {
      fs.mkdirSync(d, { recursive: true });
    }

    // Copy user's real cropped cover artwork and launcher icons
    const icon192 = path.resolve(__dirname, 'public', 'pwa-192x192.png');
    const icon512 = path.resolve(__dirname, 'public', 'pwa-512x512.png');
    const coverPng = path.resolve(__dirname, 'public', 'nexus-cover.png');
    const srcSmall = fs.existsSync(icon192) ? icon192 : coverPng;
    const srcLarge = fs.existsSync(icon512) ? icon512 : coverPng;

    if (fs.existsSync(srcSmall)) {
      fs.copyFileSync(srcSmall, path.join(projectDir, 'app/src/main/res/mipmap-hdpi/ic_launcher.png'));
      fs.copyFileSync(srcSmall, path.join(projectDir, 'app/src/main/res/mipmap-xhdpi/ic_launcher.png'));
    }
    if (fs.existsSync(srcLarge)) {
      fs.copyFileSync(srcLarge, path.join(projectDir, 'app/src/main/res/mipmap-xxhdpi/ic_launcher.png'));
      fs.copyFileSync(srcLarge, path.join(projectDir, 'app/src/main/res/mipmap-xxxhdpi/ic_launcher.png'));
    }
    if (fs.existsSync(coverPng)) {
      fs.copyFileSync(coverPng, path.join(projectDir, 'app/src/main/res/drawable/nexus_cover.png'));
    }

    fs.writeFileSync(
      path.join(projectDir, 'settings.gradle'),
      `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "Nexus"
include ':app'
`,
      'utf-8'
    );

    fs.writeFileSync(
      path.join(projectDir, 'build.gradle'),
      `plugins {
    id 'com.android.application' version '8.5.2' apply false
}
`,
      'utf-8'
    );

    fs.writeFileSync(
      path.join(projectDir, 'gradle.properties'),
      `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
android.nonTransitiveRClass=true
`,
      'utf-8'
    );

    fs.writeFileSync(
      path.join(projectDir, 'app/build.gradle'),
      `plugins {
    id 'com.android.application'
}

android {
    namespace 'app.nexus.ai.assistant'
    compileSdk 34

    defaultConfig {
        applicationId "app.nexus.ai.assistant"
        minSdk 24
        targetSdk 34
        versionCode 1
        versionName "1.0.0"
    }

    buildTypes {
        release {
            minifyEnabled false
        }
    }

    compileOptions {
        sourceCompatibility JavaVersion.VERSION_17
        targetCompatibility JavaVersion.VERSION_17
    }
}

dependencies {
    implementation 'androidx.appcompat:appcompat:1.7.0'
}
`,
      'utf-8'
    );

    fs.writeFileSync(
      path.join(projectDir, 'app/src/main/res/values/strings.xml'),
      `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">Nexus</string>
    <string name="nexus_url">${safeXmlUrl}</string>
</resources>
`,
      'utf-8'
    );

    fs.writeFileSync(
      path.join(projectDir, 'app/src/main/res/values/styles.xml'),
      `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.Nexus" parent="Theme.AppCompat.Light.NoActionBar">
        <item name="android:statusBarColor">#1E40AF</item>
        <item name="android:windowBackground">#FDFCFB</item>
    </style>
</resources>
`,
      'utf-8'
    );

    fs.writeFileSync(
      path.join(projectDir, 'app/src/main/res/layout/activity_main.xml'),
      `<?xml version="1.0" encoding="utf-8"?>
<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="#FDFCFB">

    <WebView
        android:id="@+id/nexus_webview"
        android:layout_width="match_parent"
        android:layout_height="match_parent" />

    <LinearLayout
        android:id="@+id/splash_overlay"
        android:layout_width="match_parent"
        android:layout_height="match_parent"
        android:gravity="center"
        android:orientation="vertical"
        android:background="#FDFCFB"
        android:padding="32dp">

        <ImageView
            android:layout_width="180dp"
            android:layout_height="180dp"
            android:src="@drawable/nexus_cover"
            android:contentDescription="@string/app_name"
            android:scaleType="fitCenter" />

        <TextView
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="16dp"
            android:text="Nexus"
            android:textColor="#141413"
            android:textSize="22sp"
            android:textStyle="bold" />

        <TextView
            android:id="@+id/status_text"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="8dp"
            android:text="Conectando..."
            android:textColor="#5A5A55"
            android:textSize="13sp" />
    </LinearLayout>
</FrameLayout>
`,
      'utf-8'
    );

    fs.writeFileSync(
      path.join(projectDir, 'app/src/main/AndroidManifest.xml'),
      `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />

    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:roundIcon="@mipmap/ic_launcher"
        android:supportsRtl="true"
        android:usesCleartextTraffic="false"
        android:theme="@style/Theme.Nexus">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:configChanges="orientation|screenSize|keyboardHidden">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`,
      'utf-8'
    );

    fs.writeFileSync(
      path.join(projectDir, 'app/src/main/java/app/nexus/ai/assistant/MainActivity.java'),
      `package app.nexus.ai.assistant;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;

public class MainActivity extends AppCompatActivity {
    private static final String NEXUS_URL = "${safeJavaUrl}";
    private WebView webView;
    private View splashOverlay;
    private TextView statusText;
    private ValueCallback<Uri[]> filePathCallback;

    private final ActivityResultLauncher<Intent> fileChooserLauncher =
        registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
            if (filePathCallback == null) return;
            Uri[] results = null;
            if (result.getResultCode() == RESULT_OK && result.getData() != null && result.getData().getData() != null) {
                results = new Uri[]{ result.getData().getData() };
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        });

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        webView = findViewById(R.id.nexus_webview);
        splashOverlay = findViewById(R.id.splash_overlay);
        statusText = findViewById(R.id.status_text);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                splashOverlay.setVisibility(View.GONE);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    splashOverlay.setVisibility(View.VISIBLE);
                    statusText.setText("No se pudo conectar. Revisa tu internet o toca para reintentar.");
                    splashOverlay.setOnClickListener(v -> {
                        statusText.setText("Reintentando...");
                        webView.loadUrl(NEXUS_URL);
                    });
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = callback;
                try {
                    fileChooserLauncher.launch(params.createIntent());
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }
        });

        webView.loadUrl(NEXUS_URL);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
`,
      'utf-8'
    );

    fs.writeFileSync(
      path.join(projectDir, '.github/workflows/build-apk.yml'),
      `name: Compilar APK de Nexus

on:
  workflow_dispatch:
  push:
    branches: [ main, master ]

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Obtener código
        uses: actions/checkout@v4

      - name: Configurar Java 17
        uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '17'

      - name: Configurar Android SDK
        uses: android-actions/setup-android@v3

      - name: Configurar Gradle
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.7'

      - name: Compilar APK
        run: gradle assembleDebug --no-daemon

      - name: Publicar APK descargable
        uses: actions/upload-artifact@v4
        with:
          name: Nexus-APK
          path: app/build/outputs/apk/debug/app-debug.apk
`,
      'utf-8'
    );

    fs.writeFileSync(
      path.join(projectDir, 'twa-manifest.json'),
      JSON.stringify(buildTwaManifest(origin), null, 2),
      'utf-8'
    );

    fs.writeFileSync(
      path.join(projectDir, 'INSTRUCCIONES_APK.txt'),
      `PROYECTO ANDROID NATIVO PARA NEXUS
URL configurada: ${origin}

CÓMO OBTENER TU ARCHIVO .APK SIN INSTALAR ANDROID STUDIO:
1. Sube el contenido de esta carpeta a un repositorio nuevo en GitHub (puede ser privado).
2. Ve a la pestaña "Actions" de tu repositorio.
3. GitHub compilará automáticamente el archivo .APK (workflow "Compilar APK de Nexus").
4. Cuando termine (aprox. 2 minutos), abre la ejecución y descarga "Nexus-APK".
5. Descomprime el archivo e instala app-debug.apk en tu Android.

OPCIÓN CON ANDROID STUDIO (en PC):
1. Abre esta carpeta en Android Studio.
2. Ve a Build > Build Bundle(s) / APK(s) > Build APK(s).
3. Instala app/build/outputs/apk/debug/app-debug.apk en tu teléfono.

IMPORTANTE:
- Usa la URL PUBLICADA de tu app (con el botón Publish) para que funcione fuera de la vista previa.
- Tu portada e iconos personalizados ya están incluidos en res/drawable y res/mipmap-*.
- Las claves API permanecen seguras en el servidor de Nexus (nunca dentro del APK).
`,
      'utf-8'
    );

    // Build real ZIP using Python's built-in zipfile module (zero extra npm deps)
    const pyScript = `
import os, sys, zipfile
src = sys.argv[1]
dst = sys.argv[2]
with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as zf:
    for root, dirs, files in os.walk(src):
        for f in files:
            full = os.path.join(root, f)
            rel = os.path.relpath(full, os.path.dirname(src))
            zf.write(full, rel)
`;
    await execFileAsync('python3', ['-c', pyScript, projectDir, zipPath]);

    const zipBytes = fs.readFileSync(zipPath);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="nexus-android-apk.zip"');
    res.setHeader('Content-Length', String(zipBytes.length));
    res.status(200).end(zipBytes);
  } catch (err) {
    res.status(500).json({
      error: 'No se pudo generar el paquete Android en este momento.',
      detail: err instanceof Error ? err.message : String(err),
    });
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}
