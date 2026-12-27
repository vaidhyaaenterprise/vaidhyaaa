import type { SampleCallRecording } from './landing-demo-scripts';

export const rescheduleRecording: SampleCallRecording = {
  src: '/audio/appointment-reschedule.mp3',
  language: 'ta',
  audioLabel: 'Tamil + English audio',
  originalTranscriptLabel: 'Original',
  duration: 103.08,
  outcomeAt: 85.57,
  // The cue times include the encoder delay of the published MP3.
  cues: [
    {
      start: 2.45,
      end: 6.53,
      speaker: 'agent',
      text: {
        ta: 'வணக்கம், நான் Harsha கிளினிக்கிலிருந்து பேசுகிறேன். உங்களுக்கு நான் எப்படி உதவ முடியும்?',
        en: 'Hello, I’m calling from Harsha Clinic. How can I help you?',
        hi: 'नमस्ते, मैं हर्षा क्लिनिक से बोल रही हूँ। मैं आपकी कैसे मदद कर सकती हूँ?',
      },
    },
    {
      start: 7.66,
      end: 12.03,
      speaker: 'patient',
      text: {
        ta: 'ஆ, எனக்கு நான் அப்பாயின்மென்ட் புக் பண்ணியிருந்தேன், அதை ரீஸ்கெட்யூல் பண்ணனும்.',
        en: 'I booked an appointment and need to reschedule it.',
        hi: 'मैंने एक अपॉइंटमेंट बुक किया था। उसका समय बदलना है।',
      },
    },
    {
      start: 12.29,
      end: 17.9,
      speaker: 'agent',
      text: {
        ta: 'சரி, கண்டிப்பா பண்ணிடலாம். உங்களுடைய அப்பாயின்மென்ட்டை செக் பண்ண, உங்களுடைய 10 digit mobile number-ஐ கொஞ்சம் சொல்ல முடியுமா?',
        en: 'Sure, we can do that. Could you tell me your 10-digit mobile number so I can look up your appointment?',
        hi: 'ज़रूर, समय बदल सकते हैं। आपका अपॉइंटमेंट ढूँढने के लिए क्या आप अपना 10 अंकों वाला मोबाइल नंबर बता सकते हैं?',
      },
    },
    {
      start: 19.96,
      end: 21.53,
      speaker: 'patient',
      text: {
        ta: 'ஆ, நான் கால் பண்ணியிருக்கிற நம்பர் தான்.',
        en: 'It’s the number I’m calling from.',
        hi: 'जिस नंबर से मैं कॉल कर रहा हूँ, वही नंबर है।',
      },
    },
    {
      start: 25.46,
      end: 27.9,
      speaker: 'agent',
      text: {
        ta: 'ஓ சரி, உங்களுடைய appointment கிடைச்சிருச்சு.',
        en: 'Okay, I found your appointment.',
        hi: 'ठीक है, आपका अपॉइंटमेंट मिल गया है।',
      },
    },
    {
      start: 28.04,
      end: 35.6,
      speaker: 'agent',
      text: {
        ta: 'Pren என்ற பெயரில், டிசம்பர் 26, Saturday காலை 9:30 மணிக்கு டாக்டர் Sachin அவர்களுடன் appointment confirm ஆகி இருக்கு.',
        en: 'It’s confirmed under the name Pren for Saturday, 26 December at 9:30 AM with Dr. Sachin.',
        hi: 'प्रेन के नाम पर शनिवार, 26 दिसंबर को सुबह 9:30 बजे डॉ. सचिन के साथ अपॉइंटमेंट तय है।',
      },
    },
    {
      start: 35.62,
      end: 40.57,
      speaker: 'agent',
      text: {
        ta: 'இதை வேற ஒரு date அல்லது time-க்கு மாத்தணுமா? உங்களுக்கு எந்த date மற்றும் time வசதியா இருக்கும்?',
        en: 'Would you like to change it to another date or time? What date and time work for you?',
        hi: 'क्या आप इसकी तारीख या समय बदलना चाहते हैं? कौन-सी तारीख और समय आपके लिए ठीक रहेगा?',
      },
    },
    {
      start: 42.62,
      end: 45.62,
      speaker: 'patient',
      originalLanguage: 'en',
      text: {
        ta: 'Yeah, check for tomorrow, check for Monday.',
        en: 'Yeah, check for tomorrow, check for Monday.',
        hi: 'हाँ, कल के लिए देखिए, सोमवार के लिए देखिए।',
      },
    },
    {
      start: 46.71,
      end: 53.24,
      speaker: 'agent',
      originalLanguage: 'en',
      text: {
        ta: 'Since today is Friday, December 25th, tomorrow would be Saturday, December 26th, and Monday would be December 28th.',
        en: 'Since today is Friday, December 25th, tomorrow would be Saturday, December 26th, and Monday would be December 28th.',
        hi: 'आज शुक्रवार, 25 दिसंबर है। कल शनिवार, 26 दिसंबर होगा और सोमवार 28 दिसंबर होगा।',
      },
    },
    {
      start: 53.38,
      end: 55.59,
      speaker: 'agent',
      originalLanguage: 'en',
      text: {
        ta: 'Which one of these dates would you prefer to check for?',
        en: 'Which one of these dates would you prefer to check for?',
        hi: 'इनमें से किस तारीख के लिए समय देखूँ?',
      },
    },
    {
      start: 57.19,
      end: 60.76,
      speaker: 'patient',
      originalLanguage: 'en',
      text: {
        ta: 'Yeah, I need for Monday and at 10 a.m.',
        en: 'Yeah, I need for Monday and at 10 a.m.',
        hi: 'हाँ, मुझे सोमवार सुबह 10 बजे चाहिए।',
      },
    },
    {
      start: 65.75,
      end: 70.27,
      speaker: 'agent',
      originalLanguage: 'en',
      text: {
        ta: 'Great, 10:00 AM on Monday, December 28th is available with Doctor Sachin.',
        en: 'Great, 10:00 AM on Monday, December 28th is available with Doctor Sachin.',
        hi: 'ठीक है, सोमवार, 28 दिसंबर को सुबह 10 बजे डॉ. सचिन उपलब्ध हैं।',
      },
    },
    {
      start: 70.31,
      end: 73.35,
      speaker: 'agent',
      originalLanguage: 'en',
      text: {
        ta: 'So, shall I go ahead and reschedule your appointment to this new time?',
        en: 'So, shall I go ahead and reschedule your appointment to this new time?',
        hi: 'क्या मैं इस नए समय के लिए आपका अपॉइंटमेंट बदलने का अनुरोध भेज दूँ?',
      },
    },
    {
      start: 76.33,
      end: 76.97,
      speaker: 'patient',
      originalLanguage: 'ta-Latn',
      text: {
        ta: 'Okay pannu.',
        en: 'Okay, go ahead.',
        hi: 'ठीक है, कर दीजिए।',
      },
    },
    {
      start: 85.57,
      end: 90.75,
      speaker: 'agent',
      originalLanguage: 'en',
      text: {
        ta: 'I have submitted the request to reschedule your appointment to Monday, December 28th at 10:00 AM.',
        en: 'I have submitted the request to reschedule your appointment to Monday, December 28th at 10:00 AM.',
        hi: 'मैंने आपका अपॉइंटमेंट सोमवार, 28 दिसंबर को सुबह 10 बजे करने का अनुरोध भेज दिया है।',
      },
    },
    {
      start: 90.89,
      end: 93.21,
      speaker: 'agent',
      originalLanguage: 'en',
      text: {
        ta: 'This is now awaiting confirmation from the clinic.',
        en: 'This is now awaiting confirmation from the clinic.',
        hi: 'अब क्लिनिक की पुष्टि का इंतज़ार है।',
      },
    },
    {
      start: 93.39,
      end: 95.06,
      speaker: 'agent',
      originalLanguage: 'en',
      text: {
        ta: 'Is there anything else I can help you with?',
        en: 'Is there anything else I can help you with?',
        hi: 'क्या आपको किसी और चीज़ में मदद चाहिए?',
      },
    },
    {
      start: 97.78,
      end: 98.78,
      speaker: 'patient',
      originalLanguage: 'ta-Latn',
      text: {
        ta: 'Illa venda.',
        en: 'No, nothing else.',
        hi: 'नहीं, और कुछ नहीं।',
      },
    },
    {
      start: 99.79,
      end: 102.41,
      speaker: 'agent',
      originalLanguage: 'en',
      text: {
        ta: 'Thank you for calling Harsha clinic. Have a great day!',
        en: 'Thank you for calling Harsha clinic. Have a great day!',
        hi: 'हर्षा क्लिनिक को कॉल करने के लिए धन्यवाद। आपका दिन शुभ हो!',
      },
    },
  ],
};
