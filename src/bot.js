// EV Charger Chatbot State Machine

export const STATES = {
  WELCOME: 'STATE_WELCOME',
  GET_NAME: 'STATE_GET_NAME',
  GET_VEHICLE: 'STATE_GET_VEHICLE',
  GET_BATTERY: 'STATE_GET_BATTERY',
  GET_LOCATION: 'STATE_GET_LOCATION',
  GET_DATETIME: 'STATE_GET_DATETIME',
  CONFIRMATION: 'STATE_CONFIRMATION',
  COMPLETED: 'STATE_COMPLETED'
};

// In-memory session store (phone/JID -> session object)
const sessions = new Map();

export function getOrCreateSession(sessionId) {
  if (!sessions.has(sessionId)) {
    sessions.set(sessionId, {
      state: STATES.WELCOME,
      data: {
        name: null,
        vehicle: null,
        battery: null,
        location: null,
        datetime: null
      },
      createdAt: new Date().toISOString(),
      lastUpdated: new Date().toISOString()
    });
  }
  return sessions.get(sessionId);
}

export function resetSession(sessionId) {
  sessions.set(sessionId, {
    state: STATES.WELCOME,
    data: {
      name: null,
      vehicle: null,
      battery: null,
      location: null,
      datetime: null
    },
    createdAt: new Date().toISOString(),
    lastUpdated: new Date().toISOString()
  });
  return sessions.get(sessionId);
}

/**
 * Handle incoming message
 * @param {string} sessionId Unique ID (e.g. phone number)
 * @param {string} messageText Incoming user message text
 * @param {object} messageMetadata Optional metadata (e.g. { location: { lat, lng } })
 * @returns {object} { responses: string[], state: string, crmPayload: object | null }
 */
export function handleIncomingMessage(sessionId, messageText, messageMetadata = null) {
  const session = getOrCreateSession(sessionId);
  session.lastUpdated = new Date().toISOString();
  
  const text = (messageText || '').trim();
  const responses = [];
  let crmPayload = null;

  // Global restart command
  if (text.toLowerCase() === 'restart') {
    resetSession(sessionId);
    const newSession = sessions.get(sessionId);
    responses.push(
      `🔄 Let's restart your booking request!`,
      `🚗 *Welcome to SparkCharge Premium!* ⚡\n\nSit back and relax while we juice up your EV! With our *Pick, Charge, & Drop* service, we collect your car, charge it to 100%, and return it to you safely.\n\nTo get started, may I please have your *first and last name*? 👤`
    );
    newSession.state = STATES.GET_NAME;
    return { responses, state: newSession.state, sessionData: newSession.data, crmPayload };
  }

  switch (session.state) {
    case STATES.WELCOME:
      // The Hook & Welcome
      responses.push(
        `🚗 *Welcome to SparkCharge Premium!* ⚡\n\nSit back and relax while we juice up your EV! With our *Pick, Charge, & Drop* service, we collect your car, charge it to 100%, and return it to you safely.\n\nTo get started, may I please have your *first and last name*? 👤`
      );
      session.state = STATES.GET_NAME;
      break;

    case STATES.GET_NAME:
      // Validate Name: length >= 2, only letters and spaces
      const nameRegex = /^[a-zA-Z\s]{2,40}$/;
      if (nameRegex.test(text)) {
        session.data.name = text;
        responses.push(
          `Nice to meet you, *${text}*! 👋`,
          `What is the *make and model of your EV*? (e.g., *Tata Nexon EV*, *Tesla Model Y*, *Hyundai Ioniq 5*) 🚗`
        );
        session.state = STATES.GET_VEHICLE;
      } else {
        responses.push(
          `Oops! That doesn't look like a valid name. 🤔 Could you please type your *first and last name* (letters only)?`
        );
      }
      break;

    case STATES.GET_VEHICLE:
      // Validate Vehicle: length >= 3
      if (text.length >= 3 && text.length <= 50) {
        session.data.vehicle = text;
        responses.push(
          `A *${text}*! Outstanding choice. ⚡`,
          `What is your EV's *current battery percentage*? Just an estimate is fine! (e.g., *25%* or *40*) 🔋`
        );
        session.state = STATES.GET_BATTERY;
      } else {
        responses.push(
          `Hmm, I didn't quite catch that. Please type the *make and model of your electric vehicle* (e.g., *Nexon EV*). 🚙`
        );
      }
      break;

    case STATES.GET_BATTERY:
      // Validate Battery: percentage 0-99
      const batteryRegex = /\b(\d{1,3})\b/;
      const match = text.match(batteryRegex);
      if (match) {
        const percentage = parseInt(match[1], 10);
        if (percentage >= 100) {
          responses.push(
            `Wait, if your EV is already fully charged at 100%, you don't need our service! 😄 Please provide a lower estimate so we can boost it up for you. 🔋`
          );
        } else if (percentage >= 0 && percentage < 100) {
          session.data.battery = percentage;
          responses.push(
            `Got it, starting at *${percentage}%* battery!`,
            `Where should our driver *pick up your vehicle*? 📍\n\n_Tip: You can type your address or drop a WhatsApp Location Pin!_`
          );
          session.state = STATES.GET_LOCATION;
        } else {
          responses.push(
            `Please enter a valid battery percentage between *0% and 99%*. 🔋`
          );
        }
      } else {
        responses.push(
          `Please enter a valid number for the battery percentage (e.g., *20%* or *40*). 🔋`
        );
      }
      break;

    case STATES.GET_LOCATION:
      // Validate Location: Check if location object is passed or text length >= 8
      let locationAddress = '';
      let isPin = false;
      let lat = null;
      let lng = null;

      if (messageMetadata && messageMetadata.location) {
        lat = messageMetadata.location.latitude || messageMetadata.location.lat;
        lng = messageMetadata.location.longitude || messageMetadata.location.lng;
        locationAddress = `📍 WhatsApp Location Pin (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
        isPin = true;
      } else if (text.length >= 8) {
        locationAddress = text;
      }

      if (locationAddress) {
        session.data.location = {
          address: locationAddress,
          isPin: isPin,
          lat: lat,
          lng: lng
        };
        responses.push(
          `Received! We'll find you there. 📍`,
          `When would you like us to pick up your EV? Please share your *preferred date and time* (e.g., *Tomorrow at 10 AM* or *June 30th at 2 PM*). 📅`
        );
        session.state = STATES.GET_DATETIME;
      } else {
        responses.push(
          `I need a location to dispatch our driver. Please type your *full pickup address* or send a *Location Pin*! 📍`
        );
      }
      break;

    case STATES.GET_DATETIME:
      // Validate Preferred Date & Time: simple check length >= 4
      if (text.length >= 4) {
        session.data.datetime = text;
        const locText = session.data.location.address;
        responses.push(
          `Perfect! Let's double check your booking details:\n\n👤 *Name:* ${session.data.name}\n🚗 *EV:* ${session.data.vehicle}\n🔋 *Current Battery:* ${session.data.battery}%\n📍 *Pickup Location:* ${locText}\n📅 *Time:* ${session.data.datetime}\n\nIs this information correct?\n\n1️⃣ *Yes, looks good!*\n2️⃣ *No, let me restart.*`
        );
        session.state = STATES.CONFIRMATION;
      } else {
        responses.push(
          `Please suggest a specific date and time for pickup (e.g., *Tomorrow at 3 PM*). ⏰`
        );
      }
      break;

    case STATES.CONFIRMATION:
      const cleanText = text.toLowerCase();
      if (cleanText === '1' || cleanText.includes('yes') || cleanText.includes('yep') || cleanText.includes('correct') || cleanText === 'looks good') {
        responses.push(
          `🎉 *Booking requested!*\n\nThank you, *${session.data.name}*. Our coordinator is verifying driver availability and will contact you shortly to confirm the dispatch. Get ready to enjoy a fully charged EV! ⚡🚗\n\nHave a wonderful day!`
        );
        session.state = STATES.COMPLETED;

        // Build CRM Payload
        crmPayload = {
          lead_source: 'WhatsApp Chatbot',
          timestamp: new Date().toISOString(),
          customer: {
            phone: sessionId,
            name: session.data.name
          },
          service_details: {
            service_type: 'Pick, Charge, & Drop',
            vehicle_make_model: session.data.vehicle,
            current_battery_estimate: session.data.battery,
            pickup_location: {
              address_text: session.data.location.address,
              coordinates: session.data.location.isPin ? {
                latitude: session.data.location.lat,
                longitude: session.data.location.lng
              } : null,
              google_maps_url: session.data.location.isPin 
                ? `https://maps.google.com/?q=${session.data.location.lat},${session.data.location.lng}` 
                : null
            },
            preferred_pickup_time: session.data.datetime
          },
          status: 'pending_driver_dispatch'
        };
      } else if (cleanText === '2' || cleanText.includes('no') || cleanText.includes('restart') || cleanText.includes('wrong')) {
        responses.push(
          `Let's start over to correct the details.`,
          `🚗 May I please have your *first and last name*? 👤`
        );
        session.data = {
          name: null,
          vehicle: null,
          battery: null,
          location: null,
          datetime: null
        };
        session.state = STATES.GET_NAME;
      } else {
        responses.push(
          `Please reply with *1* (Yes, looks good!) to confirm, or *2* (No, let me restart) if you'd like to change something. 👍`
        );
      }
      break;

    case STATES.COMPLETED:
      responses.push(
        `Your booking request is already being processed! 📞 A coordinator will call you shortly. \n\nIf you would like to request another booking, just type *restart*.`
      );
      break;

    default:
      responses.push(`Something went wrong. Let's restart.\n\nType *restart* to start over.`);
      session.state = STATES.WELCOME;
      break;
  }

  return {
    responses,
    state: session.state,
    sessionData: session.data,
    crmPayload
  };
}
