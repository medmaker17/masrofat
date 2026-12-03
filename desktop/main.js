const { app, BrowserWindow, protocol, net, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const WEB_ROOT = path.resolve(__dirname, 'app-web');

// Must be called before app.whenReady() so IndexedDB, crypto.subtle, and SharedArrayBuffer work at masrofat://app/
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'masrofat',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

function getModelsDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'models');
  }
  return path.resolve(__dirname, '..', '.models');
}

function resolveStaticFile(requestUrl) {
  const parsed = new URL(requestUrl);
  let pathname = decodeURIComponent(parsed.pathname || '/');
  if (pathname === '/') {
    pathname = '/index.html';
  }

  if (pathname.startsWith('/models/')) {
    const relModel = pathname.slice('/models/'.length).replace(/^\/+/, '');
    const modelsDir = getModelsDir();
    const modelCandidate = path.resolve(modelsDir, relModel);
    if (
      modelCandidate.startsWith(modelsDir + path.sep) &&
      fs.existsSync(modelCandidate) &&
      fs.statSync(modelCandidate).isFile()
    ) {
      return modelCandidate;
    }
  }

  const relativePath = pathname.replace(/^\/+/, '');
  const candidate = path.resolve(WEB_ROOT, relativePath);

  if (candidate !== WEB_ROOT && !candidate.startsWith(WEB_ROOT + path.sep)) {
    return path.join(WEB_ROOT, 'index.html');
  }

  if (fs.existsSync(candidate)) {
    const stat = fs.statSync(candidate);
    if (stat.isFile()) {
      return candidate;
    }
    if (stat.isDirectory()) {
      const dirIndex = path.join(candidate, 'index.html');
      if (fs.existsSync(dirIndex) && fs.statSync(dirIndex).isFile()) {
        return dirIndex;
      }
    }
  }

  const htmlCandidate = candidate + '.html';
  if (
    htmlCandidate.startsWith(WEB_ROOT + path.sep) &&
    fs.existsSync(htmlCandidate) &&
    fs.statSync(htmlCandidate).isFile()
  ) {
    return htmlCandidate;
  }

  return path.join(WEB_ROOT, 'index.html');
}

function isExternalHttpUrl(targetUrl) {
  return targetUrl.startsWith('https://') || targetUrl.startsWith('http://');
}

function withIsolationHeaders(response) {
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 360,
    minHeight: 640,
    autoHideMenuBar: true,
    icon: path.join(WEB_ROOT, 'icon-512.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalHttpUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isExternalHttpUrl(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  mainWindow.loadURL('masrofat://app/');
}

app.whenReady().then(() => {
  protocol.handle('masrofat', async (request) => {
    const parsed = new URL(request.url);
    if (parsed.pathname.startsWith('/__ollama/')) {
      const rawSubPath = parsed.pathname.slice('/__ollama'.length);
      if (!rawSubPath.startsWith('/api/') || rawSubPath.includes('..')) {
        return new Response('Forbidden', { status: 403 });
      }
      const targetPath = rawSubPath + parsed.search;
      const targetUrl = `http://127.0.0.1:11434${targetPath}`;
      const safeHeaders = new Headers();
      const contentType = request.headers.get('content-type');
      const accept = request.headers.get('accept');
      if (contentType) safeHeaders.set('content-type', contentType);
      if (accept) safeHeaders.set('accept', accept);
      const init = {
        method: request.method,
        headers: safeHeaders,
      };
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        init.body = await request.arrayBuffer();
      }
      const res = await fetch(targetUrl, init);
      return withIsolationHeaders(res);
    }

    const filePath = resolveStaticFile(request.url);
    const res = await net.fetch(pathToFileURL(filePath).toString());
    return withIsolationHeaders(res);
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
