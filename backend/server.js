require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const nodemailer = require('nodemailer');
const { google } = require('googleapis');

// Initialize Express app
const app = express();
const PORT = process.env.PORT || 5000;

// Logger Utility for structured logging
// Color codes for console logs
const colors = {
  reset: "\x1b[0m",
  info: "\x1b[36m",    // Cyan
  warn: "\x1b[33m",    // Yellow
  error: "\x1b[31m",   // Red
  success: "\x1b[32m", // Green
  debug: "\x1b[35m"    // Magenta
};

// Logger Utility for structured logging
const logger = {
  info: (msg, meta = '') => {
    const timestamp = new Date().toISOString();
    console.log(`${colors.info}[${timestamp}] [INFO] ℹ️ ${msg}${colors.reset}`);
    if (meta) {
      console.log(typeof meta === 'object' ? JSON.stringify(meta, null, 2) : meta);
    }
  },
  warn: (msg, meta = '') => {
    const timestamp = new Date().toISOString();
    console.warn(`${colors.warn}[${timestamp}] [WARN] ⚠️ ${msg}${colors.reset}`);
    if (meta) {
      console.warn(typeof meta === 'object' ? JSON.stringify(meta, null, 2) : meta);
    }
  },
  error: (msg, err = null) => {
    const timestamp = new Date().toISOString();
    console.error(`${colors.error}[${timestamp}] [ERROR] 🛑 ${msg}${colors.reset}`);
    if (err) {
      if (err.stack) {
        console.error(`${colors.error}${err.stack}${colors.reset}`);
      } else {
        console.error(typeof err === 'object' ? JSON.stringify(err, null, 2) : err);
      }
    }
  },
  success: (msg, meta = '') => {
    const timestamp = new Date().toISOString();
    console.log(`${colors.success}[${timestamp}] [SUCCESS] ✅ ${msg}${colors.reset}`);
    if (meta) {
      console.log(typeof meta === 'object' ? JSON.stringify(meta, null, 2) : meta);
    }
  }
};

// Middleware
app.use(cors());
app.use(express.json());

// Request logging middleware
app.use((req, res, next) => {
  logger.info(`${req.method} ${req.originalUrl}`, {
    headers: { host: req.headers.host, 'user-agent': req.headers['user-agent'] },
    query: req.query,
    body: req.body
  });
  next();
});

// In-memory storage
const appointments = [];

// OAuth2 setup
const oauth2Client = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI
);

// Email transporter setup
let transporter;
try {
  transporter = nodemailer.createTransport({
    service: 'Gmail',
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_APP_PASSWORD
    }
  });
  logger.info('Nodemailer transporter initialized successfully');
} catch (error) {
  logger.error('Failed to initialize Nodemailer transporter. Please check SMTP settings.', error);
}

// Date and Time Service
const DateTimeService = {
  getRelativeDate: (date) => {
    try {
      const today = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);
      
      // Reset time parts for accurate date comparison
      today.setHours(0, 0, 0, 0);
      tomorrow.setHours(0, 0, 0, 0);
      date.setHours(0, 0, 0, 0);

      if (date.getTime() === today.getTime()) {
        return "Today";
      } else if (date.getTime() === tomorrow.getTime()) {
        return "Tomorrow";
      }

      // Get day name for dates within next 7 days
      const daysUntil = Math.floor((date - today) / (1000 * 60 * 60 * 24));
      if (daysUntil > 0 && daysUntil < 7) {
        return date.toLocaleDateString('en-US', { weekday: 'long' });
      }

      // For other dates, return formatted date
      return date.toLocaleDateString('en-US', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      });
    } catch (error) {
      logger.error('Error in getRelativeDate:', error);
      return date.toDateString();
    }
  },

  parseRelativeDate: (dateStr) => {
    try {
      if (!dateStr || typeof dateStr !== 'string') return null;
      dateStr = dateStr.toLowerCase().trim();
      
      const today = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);
      
      // Handle relative dates (today, tomorrow)
      switch (dateStr) {
        case 'today':
          return today;
        case 'tomorrow':
          return tomorrow;
      }

      // Handle weekdays (e.g., "monday", "tuesday")
      const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
      const weekdayIndex = weekdays.indexOf(dateStr);
      if (weekdayIndex !== -1) {
        const targetDate = new Date(today);
        const currentDay = today.getDay();
        let daysToAdd = weekdayIndex - currentDay;
        if (daysToAdd <= 0) { // If the day has passed this week, go to next week
          daysToAdd += 7;
        }
        targetDate.setDate(today.getDate() + daysToAdd);
        return targetDate;
      }

      // Handle "DD Month" or "DD MonthName" format (e.g., "22 june", "23 august")
      const monthNames = {
        'january': 0, 'jan': 0,
        'february': 1, 'feb': 1,
        'march': 2, 'mar': 2,
        'april': 3, 'apr': 3,
        'may': 4,
        'june': 5, 'jun': 5,
        'july': 6, 'jul': 6,
        'august': 7, 'aug': 7,
        'september': 8, 'sep': 8,
        'october': 9, 'oct': 9,
        'november': 10, 'nov': 10,
        'december': 11, 'dec': 11
      };

      // Match patterns like "22 june" or "23 aug"
      const dateMonthMatch = dateStr.match(/^(\d{1,2})\s*([a-z]+)$/);
      if (dateMonthMatch) {
        const day = parseInt(dateMonthMatch[1]);
        const monthStr = dateMonthMatch[2];
        const monthIndex = monthNames[monthStr];
        
        if (monthIndex !== undefined && day >= 1 && day <= 31) {
          const targetDate = new Date(today.getFullYear(), monthIndex, day);
          
          // If the date has already passed this year, set it to next year
          if (targetDate < today) {
            targetDate.setFullYear(today.getFullYear() + 1);
          }
          
          return targetDate;
        }
      }

      // Try to parse as YYYY-MM-DD directly (avoiding UTC timezone shift offsets)
      const dateMatch = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (dateMatch) {
        const year = parseInt(dateMatch[1]);
        const month = parseInt(dateMatch[2]) - 1; // 0-indexed
        const day = parseInt(dateMatch[3]);
        return new Date(year, month, day);
      }
    } catch (error) {
      logger.error(`Error parsing date: "${dateStr}"`, error);
    }

    return null;
  },

  parseRelativeTime: (timeStr) => {
    try {
      if (!timeStr || typeof timeStr !== 'string') return null;
      timeStr = timeStr.toLowerCase().trim();
      
      // Clean up common prefixes like "tomorrow,", "today,", "at ", "for "
      timeStr = timeStr.replace(/^(tomorrow|today|at|on|for)\s*,?\s*/gi, '');
      
      // Handle formats like "2PM", "2:30PM", "14:30", "14:00"
      const timeRegex12Hr = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i;
      const timeRegex24Hr = /(\d{1,2}):(\d{2})/;
      
      let hours = 0;
      let minutes = 0;
      
      // Try 12-hour format first
      const match12Hr = timeStr.match(timeRegex12Hr);
      if (match12Hr) {
        hours = parseInt(match12Hr[1]);
        minutes = match12Hr[2] ? parseInt(match12Hr[2]) : 0;
        const isPM = match12Hr[3].toLowerCase() === 'pm';
        
        if (isPM && hours !== 12) hours += 12;
        if (!isPM && hours === 12) hours = 0;
      } else {
        // Try 24-hour format
        const match24Hr = timeStr.match(timeRegex24Hr);
        if (match24Hr) {
          hours = parseInt(match24Hr[1]);
          minutes = parseInt(match24Hr[2]);
        } else {
          logger.warn(`Could not extract time from string: "${timeStr}"`);
          return null;
        }
      }
      
      // Validate hours and minutes
      if (hours >= 0 && hours < 24 && minutes >= 0 && minutes < 60) {
        return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
      }
    } catch (error) {
      logger.error(`Error parsing time: "${timeStr}"`, error);
    }
    
    return null;
  },

  formatDate: (date) => {
    return date.toISOString().split('T')[0];
  },

  formatDateForDisplay: (date) => {
    return date.toLocaleDateString('en-US', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  },

  convertToIST: (date, time) => {
    const [hours, minutes] = time.split(':');
    const dateTimeIST = new Date(date);
    dateTimeIST.setHours(parseInt(hours), parseInt(minutes));
    return dateTimeIST;
  }
};

// Services
const CalendarService = {
  createEvent: async (appointmentData) => {
    const calendar = google.calendar({ version: 'v3', auth: oauth2Client });
    
    const startDateTime = DateTimeService.convertToIST(appointmentData.date, appointmentData.time);
    const endDateTime = new Date(startDateTime.getTime() + 60 * 60 * 1000); // 1 hour duration

    const event = {
      summary: `Appointment: ${appointmentData.name}`,
      description: appointmentData.description || 'No description provided',
      start: {
        dateTime: startDateTime.toISOString(),
        timeZone: 'Asia/Kolkata',
      },
      end: {
        dateTime: endDateTime.toISOString(),
        timeZone: 'Asia/Kolkata',
      },
      attendees: [{ email: appointmentData.email }],
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'email', minutes: 24 * 60 },
          { method: 'popup', minutes: 30 },
        ],
      },
    };

    logger.info(`Sending createEvent request to Google Calendar API for ${appointmentData.name}`);
    return calendar.events.insert({
      calendarId: 'primary',
      resource: event,
      sendUpdates: 'all',
    });
  }
};

const EmailService = {
  sendAppointmentConfirmation: async (appointmentData) => {
    if (!transporter) {
      throw new Error('Nodemailer transporter is not initialized');
    }

    const appointmentDateTime = DateTimeService.convertToIST(appointmentData.date, appointmentData.time);
    const formattedTime = appointmentDateTime.toLocaleTimeString('en-US', { 
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true 
    });
    const formattedDate = appointmentDateTime.toLocaleDateString('en-US', {
      timeZone: 'Asia/Kolkata',
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });

    const mailOptions = {
      from: process.env.EMAIL_USER,
      to: appointmentData.email,
      subject: 'Appointment Confirmation',
      html: `
        <h2>Appointment Confirmed</h2>
        <p>Dear ${appointmentData.name},</p>
        <p>Your appointment has been scheduled for ${formattedDate} at ${formattedTime} IST.</p>
        <p>Description: ${appointmentData.description || 'No description provided'}</p>
        <p>The event has been added to your calendar.</p>
        <p>Best regards,<br>Your Appointment Team</p>
      `
    };

    logger.info(`Sending Nodemailer email to ${appointmentData.email}`);
    return transporter.sendMail(mailOptions);
  }
};

const executeWithRetry = async (fn, retries = 3, delayMs = 1500) => {
  try {
    return await fn();
  } catch (error) {
    const isRateLimit = error.response?.status === 429;
    if (isRateLimit && retries > 0) {
      logger.warn(`Rate limit (429) encountered from VAPI API. Retrying in ${delayMs}ms... (${retries} attempts remaining)`);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return executeWithRetry(fn, retries - 1, delayMs * 2);
    }
    throw error;
  }
};

const VAPIService = {
  fetchCallDetails: async (callId) => {
    const apiKey = process.env.VAPI_PRIVATE_API_KEY || process.env.VAPI_API_KEY;
    if (!apiKey) {
      logger.error('Vapi API Key check failed: No key set in backend/.env');
      throw new Error('VAPI private API key is not configured on the server');
    }
    const url = `https://api.vapi.ai/call/${callId}`;
    const headers = {
      'Authorization': `Bearer ${apiKey}`
    };
    logger.info(`Fetching call details from Vapi API for callId: ${callId}`);
    const apiCall = () => axios.get(url, { headers });
    return executeWithRetry(apiCall);
  },

  fetchAllCalls: async (assistantId = null, limit = 50) => {
    const apiKey = process.env.VAPI_PRIVATE_API_KEY || process.env.VAPI_API_KEY;
    if (!apiKey) {
      logger.error('Vapi API Key check failed: No key set in backend/.env');
      throw new Error('VAPI private API key is not configured on the server');
    }
    let url = `https://api.vapi.ai/call?limit=${limit}`;
    if (assistantId) {
      url += `&assistantId=${encodeURIComponent(assistantId)}`;
    }
    const headers = {
      'Authorization': `Bearer ${apiKey}`
    };
    logger.info(`Fetching calls list from Vapi API (Filter assistantId: ${assistantId || 'none'})`);
    const apiCall = () => axios.get(url, { headers });
    return executeWithRetry(apiCall);
  }
};

// VAPI may return structuredData as flat fields or as UUID-keyed { name, result } entries
const normalizeStructuredData = (structuredData) => {
  if (!structuredData || typeof structuredData !== 'object') {
    return {};
  }

  const flatKeys = ['name', 'email', 'date', 'time', 'purpose'];
  const hasFlatFormat = flatKeys.some((key) => typeof structuredData[key] === 'string');

  if (hasFlatFormat) {
    return structuredData;
  }

  const normalized = {};
  for (const value of Object.values(structuredData)) {
    if (value && typeof value === 'object' && value.name && value.result !== undefined) {
      normalized[value.name] = value.result;
    }
  }
  return normalized;
};

const processAppointmentAnalysis = async (analysis) => {
  logger.info('Processing appointment analysis data...');
  
  // Handle variations: analysis.structuredData, analysis.artifact.structuredOutputs, or analysis.structuredOutputs
  const structuredData = analysis?.structuredData || analysis?.artifact?.structuredOutputs || analysis?.structuredOutputs;

  if (!structuredData || Object.keys(structuredData).length === 0) {
    logger.warn('No structuredData, structuredOutputs, or artifact.structuredOutputs object present in analysis payload');
    return analysis;
  }

  analysis.structuredData = normalizeStructuredData(structuredData);
  logger.info('Normalized structured data:', analysis.structuredData);

  const parsedDate = DateTimeService.parseRelativeDate(analysis.structuredData.date);
  const parsedTime = DateTimeService.parseRelativeTime(analysis.structuredData.time);

  if (!parsedDate || !parsedTime) {
    const errorMsg = `Failed to parse appointment date or time. Raw values -> Date: "${analysis.structuredData.date}", Time: "${analysis.structuredData.time}"`;
    logger.warn(errorMsg);
    analysis.appointment = {
      success: false,
      message: 'Failed to parse date or time',
      error: errorMsg
    };
    return analysis;
  }

  const appointmentData = {
    name: analysis.structuredData.name || '',
    email: analysis.structuredData.email || '',
    date: DateTimeService.formatDate(parsedDate),
    displayDate: {
      relative: DateTimeService.getRelativeDate(parsedDate),
      formatted: DateTimeService.formatDateForDisplay(parsedDate)
    },
    time: parsedTime,
    description: analysis.structuredData.purpose || 'Appointment from voice call'
  };

  analysis.structuredData = {
    ...analysis.structuredData,
    displayDate: appointmentData.displayDate
  };

  logger.info('Structured appointment fields parsed:', appointmentData);

  if (appointmentData.name && appointmentData.email && appointmentData.date && appointmentData.time) {
    try {
      // Check if credentials exist before setup
      if (process.env.GOOGLE_ACCESS_TOKEN && process.env.GOOGLE_REFRESH_TOKEN) {
        oauth2Client.setCredentials({
          access_token: process.env.GOOGLE_ACCESS_TOKEN,
          refresh_token: process.env.GOOGLE_REFRESH_TOKEN,
        });
      } else {
        logger.warn('Google Access/Refresh Tokens are missing. Calendar integration will require OAuth authentication.');
      }

      logger.info('Attempting to create Google Calendar event...');
      const calendarResponse = await CalendarService.createEvent(appointmentData);
      logger.success('Google Calendar event created successfully');

      const appointment = {
        id: calendarResponse.data.id,
        ...appointmentData,
        bookingTime: new Date().toISOString(),
        calendarLink: calendarResponse.data.htmlLink,
        status: 'Confirmed'
      };

      appointments.push(appointment);

      // Email sending is optional: don't crash if it fails
      try {
        logger.info(`Attempting to send email notification to ${appointment.email}`);
        await EmailService.sendAppointmentConfirmation(appointment);
        logger.success('Appointment email confirmation sent');
      } catch (emailError) {
        logger.error('Nodemailer failed to send email. Appointment remains confirmed in Calendar.', emailError);
      }

      analysis.structuredData = {
        ...analysis.structuredData,
        calendarLink: calendarResponse.data.htmlLink
      };

      analysis.appointment = {
        success: true,
        message: 'Appointment scheduled successfully!',
        details: appointment
      };
    } catch (error) {
      logger.error('Failed to create appointment in Google Calendar:', error);
      analysis.appointment = {
        success: false,
        message: 'Failed to schedule appointment',
        error: error.message
      };

      if (error.code === 401) {
        logger.warn('Google Calendar authorization required. Generating Google Auth URL.');
        analysis.appointment.authUrl = oauth2Client.generateAuthUrl({
          access_type: 'offline',
          scope: ['https://www.googleapis.com/auth/calendar'],
        });
      }
    }
  } else {
    const missing = [];
    if (!appointmentData.name) missing.push('name');
    if (!appointmentData.email) missing.push('email');
    if (!appointmentData.date) missing.push('date');
    if (!appointmentData.time) missing.push('time');
    
    const warnMsg = `Cannot book calendar event: Missing fields: ${missing.join(', ')}`;
    logger.warn(warnMsg);
    
    analysis.appointment = {
      success: false,
      message: 'Failed to schedule appointment: incomplete details',
      error: warnMsg
    };
  }

  return analysis;
};

// Routes
// OAuth2 routes
app.get('/auth/google', (req, res) => {
  logger.info('GET /auth/google invoked');
  const url = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: ['https://www.googleapis.com/auth/calendar'],
  });
  res.json({ url });
});

app.get('/auth/google/callback', async (req, res) => {
  const { code } = req.query;
  logger.info('GET /auth/google/callback invoked');
  if (!code) {
    logger.warn('OAuth callback missing "code" parameter');
    return res.status(400).send('OAuth callback code is missing');
  }

  try {
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);
    process.env.GOOGLE_ACCESS_TOKEN = tokens.access_token;
    process.env.GOOGLE_REFRESH_TOKEN = tokens.refresh_token;
    logger.success('Google OAuth tokens obtained and registered in server process environment');
    res.send('Authentication successful! You can close this window.');
  } catch (error) {
    logger.error('Error getting OAuth tokens:', error);
    res.status(500).send('Authentication failed!');
  }
});

// VAPI routes — POST receives analysis from the browser (no private API key needed)
app.post('/call-details', async (req, res) => {
  logger.info('POST /call-details invoked');
  try {
    const analysis = req.body?.analysis;
    if (!analysis?.structuredData) {
      logger.warn('POST /call-details bad request: analysis.structuredData is missing');
      return res.status(400).json({ error: 'Call analysis with structuredData is required' });
    }

    const processed = await processAppointmentAnalysis({ ...analysis });
    logger.success('POST /call-details succeeded');
    return res.status(200).json({ analysis: processed });
  } catch (error) {
    logger.error('Error processing POST /call-details:', error);
    return res.status(500).json({
      error: error.message || 'Failed to process call details'
    });
  }
});

// GET fallback — requires VAPI private API key in backend .env
app.get('/call-details', async (req, res) => {
  const callId = req.query.call_id;
  const assistantId = req.query.assistant_id || process.env.VITE_ASSISTANT_ID || process.env.ASSISTANT_ID;

  if (callId) {
    logger.info(`GET /call-details invoked for specific callId: ${callId}`);
    try {
      const response = await VAPIService.fetchCallDetails(callId);
      logger.success(`VAPI raw call details fetched successfully for callId: ${callId}`, {
        status: response.data.status,
        hasAnalysis: !!response.data.analysis,
        vapiAnalysisRaw: response.data.analysis,
        hasStructuredOutputs: !!(response.data.structuredOutputs || response.data.artifact?.structuredOutputs)
      });

      // Combine analysis, structuredOutputs and artifact into analysisPayload for robustness
      const analysisPayload = {
        ...(response.data.analysis || {}),
        structuredOutputs: response.data.structuredOutputs,
        artifact: response.data.artifact
      };

      const analysis = await processAppointmentAnalysis(analysisPayload);
      
      // Return the processed analysis along with all Vapi data as requested
      return res.status(200).json({
        analysis,
        rawCallData: response.data
      });
    } catch (error) {
      logger.error(`Error fetching call details for callId: ${callId}:`, error);

      const status = error.response?.status;
      const vapiMessage = error.response?.data?.message;

      if (status === 401) {
        return res.status(401).json({
          error: vapiMessage || 'Invalid VAPI API key. Use your private key as VAPI_PRIVATE_API_KEY in backend/.env'
        });
      }

      return res.status(status || 500).json({
        error: vapiMessage || error.message || 'Failed to fetch call details'
      });
    }
  }

  // If no specific callId is provided, list all calls and appointments
  logger.info(`GET /call-details invoked to list all calls. Assistant ID Filter: ${assistantId || 'none'}`);
  try {
    const response = await VAPIService.fetchAllCalls(assistantId);
    let calls = response.data;

    // Parse and normalize structured data for each call
    const processedCalls = (Array.isArray(calls) ? calls : []).map(call => {
      const callStructured = call.analysis?.structuredData || call.artifact?.structuredOutputs || call.structuredOutputs || {};
      const normalizedStructured = normalizeStructuredData(callStructured);
      return {
        id: call.id,
        status: call.status,
        assistantId: call.assistantId,
        createdAt: call.createdAt,
        type: call.type,
        duration: call.duration,
        endedReason: call.endedReason,
        transcript: call.transcript,
        summary: call.analysis?.summary,
        structuredData: normalizedStructured,
        successEvaluation: call.analysis?.successEvaluation
      };
    });

    logger.success(`Successfully retrieved ${processedCalls.length} calls from VAPI`);
    return res.status(200).json({
      count: processedCalls.length,
      appointments: appointments, // Current booked appointments stored locally in-memory
      calls: processedCalls
    });
  } catch (error) {
    logger.error('Error fetching all calls:', error);
    const status = error.response?.status;
    const vapiMessage = error.response?.data?.message;
    return res.status(status || 500).json({
      error: vapiMessage || error.message || 'Failed to fetch calls list'
    });
  }
});

// Auth status route
app.get('/auth/status', (req, res) => {
  const isAuthenticated = !!(process.env.GOOGLE_ACCESS_TOKEN && process.env.GOOGLE_REFRESH_TOKEN);
  logger.info(`GET /auth/status checked: isAuthenticated = ${isAuthenticated}`);
  res.json({ isAuthenticated });
});

// Error handling middleware
app.use((err, req, res, next) => {
  logger.error('Global unhandled exception handler caught error:', err);
  res.status(500).json({ error: err.message || 'Something went wrong!' });
});

// Start server
app.listen(PORT, () => {
  logger.info(`Server running on port ${PORT}`);
  console.log('\nAPI Endpoints:');
  console.log('1. POST /call-details      - Process call analysis from browser');
  console.log('2. GET  /call-details      - Fetch call details from VAPI (needs private key)');
  console.log('3. GET  /auth/google       - Start OAuth2 flow');
  console.log('4. GET  /auth/status       - Check authentication status\n');
});
