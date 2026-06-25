// main.js (backend of your Electron app)

const { app, BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

// Import the new SDK
const { GoogleGenAI } = require('@google/genai');

// --- ADD THESE NEW IMPORTS ---
const mongoose = require('mongoose');
const Emotion = require('./models/Emotion'); // Import our new model

// ---
// 
//  HERE IS THE FIX:
//  This switch prevents Chromium from pausing the webcam when the window is in the background.
app.commandLine.appendSwitch('disable-features', 'BackgroundMediaSuspend');

app.commandLine.appendSwitch('disable-renderer-backgrounding', 'true');
//
// ---

// --- Validate API Key / Credentials ---
if (!process.env.GEMINI_API_KEY) {
  console.error("CRITICAL ERROR: GEMINI_API_KEY is not defined in .env file");
  app.quit();
}
// --- ADD NEW VALIDATION FOR MONGODB ---
if (!process.env.MONGODB_URI) {
  console.error("CRITICAL ERROR: MONGODB_URI is not defined in .env file");
  app.quit();
}
// ------------------------------------

// Initialize the GenAI client using your API key
const aiClient = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Choose your model (update to a supported model name as needed)
const MODEL_NAME = 'gemini-2.0-flash-001'; // example; ensure this model is available in your account

let mainWindow;
let overlayWindow;
let dbConnected = false;
const LOCAL_DB_PATH = path.join(__dirname, 'local_emotions.json');

// --- Helper Functions for Local Fallback Storage ---
function saveEmotionLocally(emotion) {
  try {
    let data = [];
    if (fs.existsSync(LOCAL_DB_PATH)) {
      const fileContent = fs.readFileSync(LOCAL_DB_PATH, 'utf-8');
      data = JSON.parse(fileContent);
    }
    data.push({
      emotion: emotion,
      timestamp: new Date()
    });
    fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(data, null, 2), 'utf-8');
    console.log("Successfully saved emotion to local database fallback.");
  } catch (e) {
    console.error("Failed to save emotion locally:", e);
  }
}

function getLocalEmotionData() {
  try {
    if (!fs.existsSync(LOCAL_DB_PATH)) {
      return [];
    }
    const fileContent = fs.readFileSync(LOCAL_DB_PATH, 'utf-8');
    const data = JSON.parse(fileContent);
    
    const counts = {};
    data.forEach(entry => {
      const emo = entry.emotion;
      if (emo) {
        counts[emo] = (counts[emo] || 0) + 1;
      }
    });
    
    const aggregated = Object.keys(counts).map(key => ({
      _id: key,
      count: counts[key]
    }));
    
    aggregated.sort((a, b) => a._id.localeCompare(b._id));
    return aggregated;
  } catch (e) {
    console.error("Error reading local emotion data:", e);
    return [];
  }
}

// --- ADD NEW DATABASE CONNECTION FUNCTION ---
async function connectToDB() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    dbConnected = true;
    console.log("Successfully connected to MongoDB.");
  } catch (error) {
    console.error("Failed to connect to MongoDB. The application will use local fallback storage.");
    dbConnected = false;
  }
}
// ------------------------------------------

// --- Create Main UI Window ---
function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 800,
    height: 760,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      setBackgroundThrottling: false // You already had this, which is correct
    }
  });

  mainWindow.loadFile('emotional-calm-system.html');
  // mainWindow.webContents.openDevTools();

  // Close the overlay window and quit the app when the main window is closed
  mainWindow.on('closed', () => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      try {
        overlayWindow.close();
      } catch (e) {
        console.error("Failed to close overlay window:", e);
      }
    }
    app.quit();
  });
}

// --- Create Overlay Window ---
function createOverlayWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  overlayWindow = new BrowserWindow({
    width: width,
    height: height,
    x: 0,
    y: 0,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    webPreferences: {
      nodeIntegration: true
    }
  });
  overlayWindow.setIgnoreMouseEvents(true);
  overlayWindow.setOpacity(1);
  overlayWindow.setBackgroundColor('rgba(8, 8, 8, 0)');
}

// --- App Lifecycle ---
app.whenReady().then(() => {
  connectToDB(); // <-- CALL THE DB CONNECTION FUNCTION HERE
  createMainWindow();
  createOverlayWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// --- IPC: Overlay Colour Changes ---
ipcMain.on('set-overlay-color', (event, { color, opacity }) => {
  if (overlayWindow) {
    try {
      overlayWindow.setBackgroundColor(color);
      overlayWindow.setOpacity(opacity);
    } catch (e) {
      console.error("Failed to set overlay color:", e);
    }
  }
});

// --- IPC: Saving Emotions ---
ipcMain.on('save-emotion', async (event, emotion) => {
  console.log(`Received emotion to save: ${emotion}`);
  if (dbConnected) {
    try {
      const newEmotionEntry = new Emotion({
        emotion: emotion
      });
      await newEmotionEntry.save();
      console.log("Successfully saved emotion to database.");
    } catch (error) {
      console.error("Failed to save emotion to database, falling back to local storage:", error);
      saveEmotionLocally(emotion);
    }
  } else {
    saveEmotionLocally(emotion);
  }
});

// ---
//
// --- NEW IPC HANDLER: GETTING EMOTION DATA ---
//
ipcMain.handle('get-emotion-data', async () => {
  console.log("Frontend requested historical emotion data.");
  if (dbConnected) {
    try {
      // This query groups all emotions, counts them, and returns an array.
      const data = await Emotion.aggregate([
        {
          $group: {
            _id: '$emotion', // Group by the 'emotion' field
            count: { $sum: 1 } // Count how many times each emotion appears
          }
        },
        {
          $sort: { _id: 1 } // Sort alphabetically by emotion name
        }
      ]);
      console.log("Returning aggregated data to frontend:", data);
      return data;
    } catch (error) {
      console.error("Error fetching emotion data from DB, using local data:", error);
      return getLocalEmotionData();
    }
  } else {
    return getLocalEmotionData();
  }
});
// -----------------------------------------------

// --- IPC: Send Chat to AI ---
ipcMain.handle('send-chat-to-ai', async (event, { chatHistory, userMessage, emotion }) => {
  console.log(`Received message. Current emotion: ${emotion}`);

  try {
    // Build a system instruction prompt for the model
    const systemPrompt = `You are a helpful and empathetic AI assistant for an app called "Emotional Calm System".
Your goal is to be supportive and kind.
The user is currently detected as feeling: **${emotion}**.
Keep your responses concise and supportive. Do not use markdown.`;

    // Construct the prompt: you could include chatHistory if you want multi-turn follow-up
    let fullPrompt = `${systemPrompt}\n\nUser: ${userMessage}\nAssistant:`;

    // If you have past chat history, you could prepend it here like:
    if (Array.isArray(chatHistory) && chatHistory.length) {
      const historyText = chatHistory.map(entry => {
        return `${entry.user ? 'User:' : 'Assistant:'} ${entry.text}`;
      }).join('\n');
      fullPrompt = `${systemPrompt}\n\n${historyText}\nUser: ${userMessage}\nAssistant:`;
    }

    // Use the new SDK to generate content
    const response = await aiClient.models.generateContent({
      model: MODEL_NAME,
      contents: fullPrompt,
      generationConfig: {
        maxOutputTokens: 200
      }
    });

    // The response object has a `.text` property
    const text = response.text;
    console.log("AI Response:", text);

    return text;
  } catch (error) {
    console.error("Error calling Google GenAI SDK:", error);
    return "I'm sorry, I seem to be having trouble connecting to my brain. Please try again in a moment.";
  }
});

// --- IPC: Exit Application ---
ipcMain.on('exit-app', () => {
  console.log("Frontend requested application exit.");
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    try {
      overlayWindow.close();
    } catch (e) {
      console.error("Failed to close overlay window:", e);
    }
  }
  app.quit();
});

