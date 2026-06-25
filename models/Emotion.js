const mongoose = require('mongoose');

// This defines the structure for the data we will save
const emotionSchema = new mongoose.Schema({
  emotion: {
    type: String,
    required: true,
    trim: true
  },
  timestamp: {
    type: Date,
    default: Date.now
  }
});

// This creates the "Emotion" model based on the schema
module.exports = mongoose.model('Emotion', emotionSchema);