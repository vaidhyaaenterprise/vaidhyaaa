type BookingCue = {
  start: number;
  end: number;
  speaker: 'agent' | 'patient';
  text: Record<'en' | 'ta' | 'hi', string>;
};

export const bookingRecording = {
  src: '/audio/appointment-booking.mp3',
  language: 'ta',
  duration: 141.79,
  confirmedAt: 122.74,
  // Times are measured in the published MP3, including its encoder delay.
  cues: [
    {
      start: 4.13,
      end: 8.21,
      speaker: 'agent',
      text: {
        ta: 'வணக்கம், நான் Harsha கிளினிக்கிலிருந்து பேசுகிறேன். உங்களுக்கு நான் எப்படி உதவ முடியும்?',
        en: 'Hello, I’m calling from Harsha Clinic. How can I help you?',
        hi: 'नमस्ते, मैं हर्षा क्लिनिक से बोल रही हूँ। मैं आपकी कैसे मदद कर सकती हूँ?',
      },
    },
    {
      start: 9.08,
      end: 12.09,
      speaker: 'patient',
      text: {
        ta: 'எனக்கு நாளைக்கு ஹாஸ்பிடலுக்கு அப்பாயிண்ட்மெண்ட் புக் பண்ணனும்.',
        en: 'I’d like to book an appointment for tomorrow.',
        hi: 'मुझे कल के लिए अपॉइंटमेंट बुक करना है।',
      },
    },
    {
      start: 13.13,
      end: 17.82,
      speaker: 'agent',
      text: {
        ta: 'நிச்சயமாக, புக் பண்ணித் தாரேன். உங்களுக்கு என்ன பிரச்சனை, அதுக்காகத்தான் அப்பாயிண்ட்மெண்ட் புக் பண்ணணுமா?',
        en: 'Of course, I can book that for you. What’s the concern you’re making the appointment for?',
        hi: 'ज़रूर, मैं बुक कर दूँगी। किस परेशानी के लिए अपॉइंटमेंट चाहिए?',
      },
    },
    {
      start: 19.18,
      end: 23.51,
      speaker: 'patient',
      text: {
        ta: 'எனக்கு வந்து தலைவலியா இருக்கு. அதனால நாளைக்கு ஹாஸ்பிடல்ல சும்மா ஜெனரலா செக் அப் பண்ணலாம்ன்னு நினைக்கிறேன் டாக்டரை.',
        en: 'I have a headache. I thought I’d see a doctor tomorrow for a general check-up.',
        hi: 'मेरे सिर में दर्द है। सोचा कल डॉक्टर से सामान्य जाँच करवा लूँ।',
      },
    },
    {
      start: 24.21,
      end: 30.01,
      speaker: 'agent',
      text: {
        ta: 'ஓ சரி, தலைவலிக்கு general check up பண்ணிக்கலாம். புக் பண்றதுக்கு முன்னாடி, பேஷியன்ட் வயசு எவ்வளவுன்னு கொஞ்சம் சொல்ல முடியுமா?',
        en: 'Okay, we can book a general check-up for the headache. How old is the patient?',
        hi: 'ठीक है, सिरदर्द के लिए सामान्य जाँच बुक कर सकते हैं। मरीज़ की उम्र कितनी है?',
      },
    },
    {
      start: 31.29,
      end: 32.51,
      speaker: 'patient',
      text: {
        ta: 'எனக்கு 25 வயசு ஆகுது.',
        en: 'I’m 25.',
        hi: 'मैं 25 साल का हूँ।',
      },
    },
    {
      start: 37.71,
      end: 44.62,
      speaker: 'agent',
      text: {
        ta: 'சரி, நாளைக்கு அதாவது டிசம்பர் இருபத்தி ஆறாம் தேதி, சனிக்கிழமை அப்பாயிண்ட்மெண்ட் புக் பண்ணலாம். நாளைக்கு என்ன time உங்களுக்கு வசதியாக இருக்கும்?',
        en: 'We can book an appointment for tomorrow, Saturday, 26 December. What time works for you?',
        hi: 'कल, शनिवार 26 दिसंबर के लिए अपॉइंटमेंट बुक कर सकते हैं। कौन-सा समय आपके लिए ठीक रहेगा?',
      },
    },
    {
      start: 47.21,
      end: 50.39,
      speaker: 'patient',
      text: {
        ta: 'எனக்கு காலையில ஒரு 9 மணி இல்ல 10 மணி அந்த ரேஞ்சுல இருந்தா ஓகே.',
        en: 'Sometime around 9 or 10 in the morning works for me.',
        hi: 'सुबह 9 या 10 बजे के आसपास का समय ठीक रहेगा।',
      },
    },
    {
      start: 54.78,
      end: 64.45,
      speaker: 'agent',
      text: {
        ta: 'ஆமா, நாளைக்கு காலைல 9 AM-லிருந்து மதியம் 1 PM வரை slots available-ஆ இருக்கு. ஒவ்வொரு 15 minutes-க்கும் ஒரு slot இருக்கு. உங்களுக்கு கரெக்டா 10 AM-க்கு புக் பண்ணட்டுமா?',
        en: 'Tomorrow we have slots every 15 minutes from 9 AM to 1 PM. Shall I book you for 10 AM?',
        hi: 'कल सुबह 9 से दोपहर 1 बजे तक हर 15 मिनट का स्लॉट है। क्या सुबह 10 बजे बुक कर दूँ?',
      },
    },
    {
      start: 66.71,
      end: 67.45,
      speaker: 'patient',
      text: {
        ta: 'ஆ சரி ஓகே.',
        en: 'Yes, that’s fine.',
        hi: 'हाँ, ठीक है।',
      },
    },
    {
      start: 73.31,
      end: 79.54,
      speaker: 'agent',
      text: {
        ta: 'சூப்பர், 10 AM slot available-ஆ இருக்கு. இப்போ புக் பண்றதுக்கு சில விவரங்கள் தேவை. முதல்ல பேஷியன்ட் பெயர் சொல்ல முடியுமா?',
        en: 'The 10 AM slot is available. I need a few details to book it. What’s the patient’s name?',
        hi: 'सुबह 10 बजे का स्लॉट खाली है। बुकिंग के लिए कुछ जानकारी चाहिए। पहले मरीज़ का नाम बताइए।',
      },
    },
    {
      start: 81.97,
      end: 83.59,
      speaker: 'patient',
      text: {
        ta: 'நான் தான் பேஷண்ட், என் பேர் பிரேம்.',
        en: 'I’m the patient. My name is Prem.',
        hi: 'मैं ही मरीज़ हूँ। मेरा नाम प्रेम है।',
      },
    },
    {
      start: 84.33,
      end: 86.88,
      speaker: 'agent',
      text: {
        ta: 'சரி பிரேம், இப்போ உங்க WhatsApp number-ஐ சொல்ல முடியுமா?',
        en: 'Thanks, Prem. What’s your WhatsApp number?',
        hi: 'ठीक है, प्रेम। आपका WhatsApp नंबर क्या है?',
      },
    },
    {
      start: 87.66,
      end: 92.28,
      speaker: 'patient',
      text: {
        ta: 'எனக்கு வந்து வாட்ஸ்அப் நம்பர் தான், அப்பறம் கால் பண்ணிக்கலாம், அதே நம்பர் தான்.',
        en: 'My WhatsApp number is the same number I’m calling from.',
        hi: 'जिस नंबर से मैं कॉल कर रहा हूँ, वही मेरा WhatsApp नंबर है।',
      },
    },
    {
      start: 92.29,
      end: 96.52,
      speaker: 'agent',
      text: {
        ta: 'ஓ சரி, நீங்க கால் பண்ணுன அதே நம்பரை WhatsApp நம்பரா எடுத்துக்கிறேன்.',
        en: 'Okay, I’ll use the number you’re calling from for WhatsApp.',
        hi: 'ठीक है, मैं WhatsApp के लिए आपका यही नंबर इस्तेमाल करूँगी।',
      },
    },
    {
      start: 96.9,
      end: 103.05,
      speaker: 'agent',
      text: {
        ta: 'இப்போ நான் ஒருமுறை செக் பண்ணிக்கிறேன்.\nபேஷியன்ட் பெயர் பிரேம்.\nடாக்டர் Sachin.\nGeneral Consultation.',
        en: 'Let me check the details.\nPatient: Prem.\nDoctor: Dr. Sachin.\nGeneral consultation.',
        hi: 'मैं एक बार जानकारी दोहरा देती हूँ।\nमरीज़: प्रेम।\nडॉक्टर: डॉ. सचिन।\nसामान्य परामर्श।',
      },
    },
    {
      start: 103.49,
      end: 108.02,
      speaker: 'agent',
      text: {
        ta: 'நாளைக்கு, டிசம்பர் இருபத்தி ஆறாம் தேதி, சனிக்கிழமை.\nநேரம் காலைல 10 AM.',
        en: 'Tomorrow, Saturday, 26 December, at 10 AM.',
        hi: 'कल, शनिवार 26 दिसंबर, सुबह 10 बजे।',
      },
    },
    {
      start: 108.41,
      end: 111.81,
      speaker: 'agent',
      text: {
        ta: 'இந்த விவரங்கள் எல்லாம் சரிதானே? நான் அப்பாயிண்ட்மெண்ட் புக் பண்ணட்டுமா?',
        en: 'Are all those details correct? Shall I book the appointment?',
        hi: 'क्या सारी जानकारी सही है? अपॉइंटमेंट बुक कर दूँ?',
      },
    },
    {
      start: 113.04,
      end: 113.92,
      speaker: 'patient',
      text: {
        ta: 'ஆ புக் பண்ணிடுறேன்.',
        en: 'Yes, go ahead and book it.',
        hi: 'हाँ, बुक कर दीजिए।',
      },
    },
    {
      start: 122.74,
      end: 130.02,
      speaker: 'agent',
      text: {
        ta: 'உங்க அப்பாயிண்ட்மெண்ட் புக் பண்ணியாச்சு. நாளைக்கு டிசம்பர் இருபத்தி ஆறாம் தேதி, சனிக்கிழமை காலைல 10 AM-க்கு டாக்டர் Sachin-ஐ பார்க்கலாம்.',
        en: 'Your appointment is booked. You can see Dr. Sachin tomorrow, Saturday, 26 December, at 10 AM.',
        hi: 'आपका अपॉइंटमेंट बुक हो गया है। आप कल, शनिवार 26 दिसंबर को सुबह 10 बजे डॉ. सचिन से मिल सकते हैं।',
      },
    },
    {
      start: 130.34,
      end: 132.28,
      speaker: 'agent',
      text: {
        ta: 'வேற ஏதாவது உதவி உங்களுக்கு தேவைப்படுதா?',
        en: 'Do you need help with anything else?',
        hi: 'क्या आपको किसी और चीज़ में मदद चाहिए?',
      },
    },
    {
      start: 134.77,
      end: 136.49,
      speaker: 'patient',
      text: { ta: 'No.', en: 'No.', hi: 'नहीं।' },
    },
  ] as const satisfies readonly BookingCue[],
} as const;
