import type { SampleCallRecording } from './landing-demo-scripts';

export const emergencyRecording: SampleCallRecording = {
  src: '/audio/emergency-call.mp3',
  language: 'ta',
  audioLabel: 'Tamil audio',
  duration: 64.73,
  outcomeAt: 31.61,
  // Cue times are measured in the MP3, including its encoder delay.
  cues: [
    {
      start: 3.83,
      end: 7.9,
      speaker: 'agent',
      text: {
        ta: 'வணக்கம், நான் Harsha கிளினிக்கிலிருந்து பேசுகிறேன். உங்களுக்கு நான் எப்படி உதவ முடியும்?',
        en: 'Hello, this is Harsha Clinic. How can I help you?',
        hi: 'नमस्ते, मैं हर्षा क्लिनिक से बोल रही हूँ। मैं आपकी कैसे मदद कर सकती हूँ?',
      },
    },
    {
      start: 9.4,
      end: 13.53,
      speaker: 'patient',
      text: {
        ta: 'ஆ, எனக்கு நெஞ்சு வலியா இருக்கு. டாக்டரை பார்க்கணும்.',
        en: 'I have chest pain. I need to see a doctor.',
        hi: 'मेरे सीने में दर्द है। मुझे डॉक्टर को दिखाना है।',
      },
    },
    {
      start: 14.19,
      end: 16.34,
      speaker: 'agent',
      text: {
        ta: 'ஓ, சரி. உங்களுக்கு நெஞ்சு வலி இருக்கா?',
        en: 'Okay. You’re having chest pain?',
        hi: 'ठीक है। क्या आपके सीने में दर्द है?',
      },
    },
    {
      start: 16.82,
      end: 19.73,
      speaker: 'agent',
      text: {
        ta: 'அப்போ cardiology consultation-க்கு appointment book பண்ணலாம்.',
        en: 'We can book a cardiology consultation.',
        hi: 'हम हृदय रोग विशेषज्ञ के साथ परामर्श बुक कर सकते हैं।',
      },
    },
    {
      start: 19.86,
      end: 23.19,
      speaker: 'agent',
      text: {
        ta: 'ஆனா அதுக்கு முன்னாடி, நோயாளிக்கு வயசு எவ்வளவுன்னு கொஞ்சம் சொல்ல முடியுமா?',
        en: 'Before that, could you tell me how old the patient is?',
        hi: 'उससे पहले, क्या आप मरीज़ की उम्र बता सकते हैं?',
      },
    },
    {
      start: 24.62,
      end: 28.83,
      speaker: 'patient',
      text: {
        ta: 'ஆ, எனக்கு ரொம்ப சிவியரா இருக்கு. உடனே புக் பண்ணு.',
        en: 'It’s very severe. Book it right away.',
        hi: 'दर्द बहुत तेज़ है। तुरंत बुक कर दीजिए।',
      },
    },
    {
      start: 29.49,
      end: 31.29,
      speaker: 'agent',
      text: {
        ta: 'உங்களுக்கு ரொம்ப சிவியரா இருக்குன்னு சொல்றீங்க.',
        en: 'You’re saying the pain is very severe.',
        hi: 'आप बता रहे हैं कि दर्द बहुत तेज़ है।',
      },
    },
    {
      start: 31.61,
      end: 36.02,
      speaker: 'agent',
      text: {
        ta: 'தயவுசெய்து உடனே பக்கத்துல இருக்குற emergency department-க்கோ இல்ல nearest hospital-க்கோ போங்க.',
        en: 'Please go to the nearest emergency department or hospital right away.',
        hi: 'कृपया तुरंत नज़दीकी आपातकालीन विभाग या अस्पताल जाएँ।',
      },
    },
    {
      start: 36.34,
      end: 38.55,
      speaker: 'agent',
      text: {
        ta: 'இது ரொம்ப முக்கியம், தயவுசெய்து தாமதிக்காதீங்க.',
        en: 'This is very important. Please don’t delay.',
        hi: 'यह बहुत ज़रूरी है। कृपया देर न करें।',
      },
    },
    {
      start: 40.19,
      end: 42.42,
      speaker: 'patient',
      text: {
        ta: 'எமர்ஜென்சிக்கு நீயே கால் பண்றியா?',
        en: 'Can you call emergency services for me?',
        hi: 'क्या आप मेरे लिए आपातकालीन सेवा को फ़ोन कर सकती हैं?',
      },
    },
    {
      start: 43.18,
      end: 45.98,
      speaker: 'agent',
      text: {
        ta: 'இல்ல, என்னால emergency services-க்கு கால் பண்ண முடியாது.',
        en: 'No, I can’t call emergency services.',
        hi: 'नहीं, मैं आपातकालीन सेवा को फ़ोन नहीं कर सकती।',
      },
    },
    {
      start: 46.26,
      end: 51.36,
      speaker: 'agent',
      text: {
        ta: 'தயவுசெய்து நீங்களே உடனே 108-க்கோ இல்ல உங்களுக்கு தெரிஞ்ச emergency நம்பர்க்கோ கால் பண்ணுங்க.',
        en: 'Please call 108 or your local emergency number right away.',
        hi: 'कृपया आप खुद तुरंत 108 या अपने स्थानीय आपातकालीन नंबर पर फ़ोन करें।',
      },
    },
    {
      start: 51.62,
      end: 54.96,
      speaker: 'agent',
      text: {
        ta: 'இல்லன்னா பக்கத்துல இருக்குறவங்க உதவி கேட்டு உடனே மருத்துவமனைக்கு போங்க.',
        en: 'Or ask someone nearby to help you get to a hospital immediately.',
        hi: 'या पास में किसी से मदद माँगकर तुरंत अस्पताल जाएँ।',
      },
    },
    {
      start: 55.1,
      end: 56.61,
      speaker: 'agent',
      text: {
        ta: 'தயவுசெய்து சீக்கிரம் போங்க.',
        en: 'Please go quickly.',
        hi: 'कृपया जल्दी जाएँ।',
      },
    },
    {
      start: 58.41,
      end: 59.39,
      speaker: 'patient',
      text: { ta: 'சரி, ஓகே, பாய்.', en: 'Okay, bye.', hi: 'ठीक है, अलविदा।' },
    },
    {
      start: 60.56,
      end: 63.92,
      speaker: 'agent',
      text: {
        ta: 'சரிங்க, உடனே மருத்துவமனைக்கு போங்க. கவனமா இருங்க. பாய்.',
        en: 'Okay, go to the hospital now. Take care. Bye.',
        hi: 'ठीक है, तुरंत अस्पताल जाएँ। अपना ध्यान रखें। अलविदा।',
      },
    },
  ],
};
