/*
  This script is a secure bridge.
  It exposes functions to our HTML file
  so it can talk to 'main.js' without exposing Node.js.
*/
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
  // This is the function you already had:
  setOverlayColor: (color, opacity) => {
    ipcRenderer.send('set-overlay-color', { color, opacity });
  },

  // This is the function you already had:
  sendChatToAI: (chatHistory, userMessage, emotion) => {
    return ipcRenderer.invoke('send-chat-to-ai', { chatHistory, userMessage, emotion });
  },

  // This is the function you already had:
  saveEmotionData: (emotion) => {
    ipcRenderer.send('save-emotion', emotion);
  },
  
  // --- ADD THIS NEW FUNCTION ---
  // This function asks main.js for the database data.
  getEmotionData: () => {
    return ipcRenderer.invoke('get-emotion-data');
  },

  // Exit the entire application cleanly
  exitApp: () => {
    ipcRenderer.send('exit-app');
  }
});