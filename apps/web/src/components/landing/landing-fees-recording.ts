import type { SampleCallRecording } from './landing-demo-scripts';

export const feesRecording: SampleCallRecording = {
  src: '/audio/doctor-fees.mp3',
  language: 'ta',
  audioLabel: 'Tamil audio',
  duration: 97.49,
  outcomeAt: 86.04,
  // Cue times are measured in the MP3, including its encoder delay.
  cues: [
    {
      start: 5.97,
      end: 10.04,
      speaker: 'agent',
      text: {
        ta: 'வணக்கம், நான் Harsha கிளினிக்கிலிருந்து பேசுகிறேன். உங்களுக்கு நான் எப்படி உதவ முடியும்?',
        en: 'Hello, I’m calling from Harsha Clinic. How can I help you?',
        hi: 'नमस्ते, मैं हर्षा क्लिनिक से बोल रही हूँ। मैं आपकी कैसे मदद कर सकती हूँ?',
      },
    },
    {
      start: 11.31,
      end: 14.55,
      speaker: 'patient',
      text: {
        ta: 'எனக்கு வந்து ஃபீவரா இருக்கு, அப்பாயிண்ட்மெண்ட் புக் பண்ணனும்.',
        en: 'I have a fever and need to book an appointment.',
        hi: 'मुझे बुखार है। एक अपॉइंटमेंट बुक करना है।',
      },
    },
    {
      start: 15.57,
      end: 21.11,
      speaker: 'agent',
      text: {
        ta: 'ஓ சரி, கவலைப்படாதீங்க. அப்பாயிண்ட்மெண்ட் புக் பண்ணிடலாம். அதுக்கு முன்னாடி, பேஷியன்ட்-ஓட வயசு எவ்வளவுன்னு சொல்ல முடியுமா?',
        en: 'Okay, don’t worry. I can book an appointment for you. First, how old is the patient?',
        hi: 'ठीक है, चिंता मत कीजिए। अपॉइंटमेंट बुक कर सकते हैं। पहले मरीज़ की उम्र बता दीजिए।',
      },
    },
    {
      start: 23.83,
      end: 24.46,
      speaker: 'patient',
      text: { ta: 'ஆ 30.', en: 'I’m 30.', hi: 'मैं 30 साल का हूँ।' },
    },
    {
      start: 25.22,
      end: 28.08,
      speaker: 'agent',
      text: {
        ta: 'சரிங்க. உங்களுக்காக general consultation புக் பண்ணலாம்.',
        en: 'Sure. We can book a general consultation for you.',
        hi: 'ठीक है। आपके लिए सामान्य परामर्श बुक कर सकते हैं।',
      },
    },
    {
      start: 28.48,
      end: 31.11,
      speaker: 'agent',
      text: {
        ta: 'உங்களுக்கு எந்த தேதியில அப்பாயிண்ட்மெண்ட் வேணும்னு சொல்லுங்க?',
        en: 'What date would you like the appointment?',
        hi: 'आपको किस तारीख का अपॉइंटमेंट चाहिए?',
      },
    },
    {
      start: 33.03,
      end: 37.3,
      speaker: 'patient',
      text: {
        ta: 'அதுக்கு முன்னாடி, டாக்டருக்கு கன்சல்டேஷன் ஃபீஸ் எவ்வளவுன்னு சொல்லட்டியா?',
        en: 'Before that, could you tell me how much the doctor charges for a consultation?',
        hi: 'उससे पहले, डॉक्टर की परामर्श फ़ीस कितनी है?',
      },
    },
    {
      start: 37.83,
      end: 45.66,
      speaker: 'agent',
      text: {
        ta: 'நிச்சயமா சொல்றேன். ஆனா, கன்சல்டேஷன் fee டாக்டரை பொறுத்து மாறும். உங்களுக்கு ஏதேனும் குறிப்பிட்ட டாக்டர் வேணுமா, இல்லன்னா நான் ஒரு டாக்டரை recommend பண்ணட்டுமா?',
        en: 'Of course. The fee depends on the doctor. Do you have a doctor in mind, or should I recommend one?',
        hi: 'ज़रूर। परामर्श फ़ीस डॉक्टर के हिसाब से बदलती है। क्या आप किसी खास डॉक्टर से मिलना चाहते हैं, या मैं किसी का सुझाव दूँ?',
      },
    },
    {
      start: 47.15,
      end: 49.81,
      speaker: 'patient',
      text: {
        ta: 'இல்ல நீயே சொல்லு ஜென்ரல் கன்சல்டேஷனுக்கு.',
        en: 'Please recommend someone for a general consultation.',
        hi: 'सामान्य परामर्श के लिए आप ही किसी डॉक्टर का सुझाव दीजिए।',
      },
    },
    {
      start: 55.47,
      end: 57.34,
      speaker: 'agent',
      text: {
        ta: 'எங்க கிளினிக்ல Dr. Sachin இருக்காங்க.',
        en: 'We have Dr. Sachin at our clinic.',
        hi: 'हमारे क्लिनिक में डॉ. सचिन हैं।',
      },
    },
    {
      start: 57.45,
      end: 59.39,
      speaker: 'agent',
      text: {
        ta: 'அவங்க கன்சல்டேஷன் fee இருநூறு ரூபா.',
        en: 'His consultation fee is ₹200.',
        hi: 'उनकी परामर्श फ़ीस ₹200 है।',
      },
    },
    {
      start: 59.74,
      end: 62.4,
      speaker: 'agent',
      text: {
        ta: 'இப்போ உங்களுக்கு எந்த தேதியில அப்பாயிண்ட்மெண்ட் வேணும்னு சொல்லுங்க?',
        en: 'What date would you like to book the appointment?',
        hi: 'अब बताइए, आपको किस तारीख का अपॉइंटमेंट चाहिए?',
      },
    },
    {
      start: 64.85,
      end: 69.6,
      speaker: 'patient',
      text: {
        ta: 'டாக்டர் வந்து நாளைக்கு எப்ப அவைலபிளா இருப்பாரு?',
        en: 'When is the doctor available tomorrow?',
        hi: 'डॉक्टर कल किस समय उपलब्ध रहेंगे?',
      },
    },
    {
      start: 76.07,
      end: 83.63,
      speaker: 'agent',
      text: {
        ta: 'ஆமா, நாளைக்கு அதாவது Saturday, டிசம்பர் இருபத்தி ஆறாம் தேதி, காலை 9 AM-லிருந்து மதியம் 1 PM வரை slots available-ஆக இருக்கு.',
        en: 'Tomorrow, Saturday, 26 December, there are slots available from 9 AM to 1 PM.',
        hi: 'कल, शनिवार 26 दिसंबर को सुबह 9 बजे से दोपहर 1 बजे तक स्लॉट उपलब्ध हैं।',
      },
    },
    {
      start: 83.93,
      end: 86.04,
      speaker: 'agent',
      text: {
        ta: 'ஒவ்வொரு 15 minutes-க்கும் ஒரு slot இருக்கு.',
        en: 'There’s a slot every 15 minutes.',
        hi: 'हर 15 मिनट पर एक स्लॉट है।',
      },
    },
    {
      start: 86.48,
      end: 88.3,
      speaker: 'agent',
      text: {
        ta: 'உங்களுக்கு எந்த time slot book பண்ணட்டும்?',
        en: 'Which slot would you like me to book?',
        hi: 'आपके लिए कौन-सा स्लॉट बुक करूँ?',
      },
    },
    {
      start: 90.08,
      end: 92.41,
      speaker: 'patient',
      text: {
        ta: 'சரி, ஓகே, நன்றி, தேங்க்யூ, பாய்.',
        en: 'Okay, thank you. Bye.',
        hi: 'ठीक है, धन्यवाद। अलविदा।',
      },
    },
    {
      start: 92.83,
      end: 96.18,
      speaker: 'agent',
      text: {
        ta: 'உங்களுக்கு உதவி பண்ணினதுல எனக்கு ரொம்ப சந்தோஷம். நன்றி, பாய்!',
        en: 'I’m glad I could help. Thank you, bye!',
        hi: 'आपकी मदद करके खुशी हुई। धन्यवाद, अलविदा!',
      },
    },
  ],
};
