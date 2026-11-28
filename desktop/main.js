const { app, BrowserWindow, protocol, net, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const WEB_ROOT = path.resolve(__dirname, 'app-web');

// Must be called before app.whenReady() so IndexedDB and crypto.subtle work at masrofat://app/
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

function resolveStaticFile(requestUrl) {
  const parsed = new URL(requestUrl);
  let pathname = decodeURIComponent(parsed.pathname || '/');
  if (pathname === '/') {
    pathname = '/index.html';
  }

  const relativePath = pathname.replace(/^\/+/, '');
  const candidate = path.resolve(WEB_ROOT, relativePath);

  // Prevent path traversal outside WEB_ROOT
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

  // Handle extensionless routes exported as <route>.html
  const htmlCandidate = candidate + '.html';
  if (
    htmlCandidate.startsWith(WEB_ROOT + path.sep) &&
    fs.existsSync(htmlCandidate) &&
    fs.statSync(htmlCandidate).isFile()
  ) {
    return htmlCandidate;
  }

  // Clean SPA fallback
  return path.join(WEB_ROOT, 'index.html');
}

function isExternalHttpUrl(targetUrl) {
  return targetUrl.startsWith('https://') || targetUrl.startsWith('http://');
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
  protocol.handle('masrofat', (request) => {
    const filePath = resolveStaticFile(request.url);
    return net.fetch(pathToFileURL(filePath).toString());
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
