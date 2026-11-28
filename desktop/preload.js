const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('masrofatDesktop', {
  isDesktop: true,
  platform: process.platform,
});
