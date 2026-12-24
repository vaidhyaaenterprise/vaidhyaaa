export const demoScripts = {
  scenarios: [
    {
      id: 'book',
      chip: 'Book an appointment',
      eyebrow: 'New patient · Cardiology · Tomorrow',
      outcomeTitle: 'Appointment created',
      outcomeBadge: 'Booked',
      tone: 'booked',
      rows: [
        ['Patient', 'Anitha'],
        ['Doctor', 'Dr. Prem · Cardiology'],
        ['Appointment', 'Tomorrow · 10:30 AM'],
        ['WhatsApp', 'Patient + doctor + clinic admins'],
      ],
      note: 'Completed without front-desk intervention.',
      followUp: 'Confirmation sent on WhatsApp to the patient, doctor and admins.',
      scripts: {
        en: [
          {
            speaker: 'patient',
            text: "Hi, I'm Anitha. I've had chest tightness since last week and need to see Dr. Prem tomorrow.",
          },
          {
            speaker: 'agent',
            text: "I'm sorry to hear that, Anitha. Dr. Prem has open slots tomorrow from 10:00 AM to 1:00 PM. Which time works for you?",
          },
          {
            speaker: 'patient',
            text: '10:30, please.',
          },
          {
            speaker: 'agent',
            text: '10:30 is open. Shall I book Dr. Prem for Anitha, tomorrow at 10:30 AM?',
          },
          {
            speaker: 'patient',
            text: 'Yes, please.',
          },
          {
            speaker: 'agent',
            text: "Done — you're booked with Dr. Prem tomorrow at 10:30 AM. I've sent the confirmation and details on WhatsApp.",
          },
        ],
        ta: [
          {
            speaker: 'patient',
            text: 'வணக்கம், நான் அனிதா. கடந்த வாரமா நெஞ்சு இறுக்கமா இருக்கு. நாளை டாக்டர் பிரேமை பார்க்கணும்.',
          },
          {
            speaker: 'agent',
            text: 'வணக்கம் அனிதா, கவலைப்படாதீங்க. நாளை டாக்டர் பிரேம் காலை 10:00 முதல் மதியம் 1:00 வரை பார்க்கலாம். எந்த நேரம் வசதி?',
          },
          {
            speaker: 'patient',
            text: '10:30 மணிக்கு போதும்.',
          },
          {
            speaker: 'agent',
            text: '10:30 நேரம் காலியா இருக்கு. அனிதா, நாளை காலை 10:30 மணிக்கு டாக்டர் பிரேமிடம் அப்பாயின்ட்மென்ட் பதிவு செய்யலாமா?',
          },
          {
            speaker: 'patient',
            text: 'ஆமா, பதிவு செய்யுங்க.',
          },
          {
            speaker: 'agent',
            text: 'சரி, நாளை காலை 10:30 மணிக்கு டாக்டர் பிரேமிடம் உங்க அப்பாயின்ட்மென்ட் புக் ஆயிடுச்சு. விவரங்களை WhatsApp-ல அனுப்பிட்டேன்.',
          },
        ],
        hi: [
          {
            speaker: 'patient',
            text: 'नमस्ते, मैं अनिता बोल रही हूँ। पिछले हफ़्ते से सीने में जकड़न है, कल डॉ. प्रेम को दिखाना है।',
          },
          {
            speaker: 'agent',
            text: 'नमस्ते अनिता, चिंता न कीजिए। कल डॉ. प्रेम सुबह 10:00 से दोपहर 1:00 तक उपलब्ध हैं। आपको कौन-सा समय ठीक रहेगा?',
          },
          {
            speaker: 'patient',
            text: '10:30 बजे ठीक है।',
          },
          {
            speaker: 'agent',
            text: '10:30 का समय खाली है। अनिता, कल सुबह 10:30 बजे डॉ. प्रेम के साथ अपॉइंटमेंट बुक कर दूँ?',
          },
          {
            speaker: 'patient',
            text: 'हाँ, बुक कर दीजिए।',
          },
          {
            speaker: 'agent',
            text: 'हो गया — कल सुबह 10:30 बजे डॉ. प्रेम के साथ आपका अपॉइंटमेंट बुक है। जानकारी WhatsApp पर भेज दी है।',
          },
        ],
      },
    },
    {
      id: 'reschedule',
      chip: 'Reschedule request',
      eyebrow: 'Existing appointment · Approval needed',
      outcomeTitle: 'Reschedule requested',
      outcomeBadge: 'Pending confirmation',
      tone: 'pending',
      rows: [
        ['Patient', 'Ramesh'],
        ['Doctor', 'Dr. Prem · Cardiology'],
        ['Requested', 'Friday · 11:00 AM'],
        ['Approval', 'Front desk · Pending confirmations'],
      ],
      note: 'Nothing changes on the calendar until your team approves it.',
      followUp: 'Waits in “Needs your action” for a one-tap approval or decline.',
      scripts: {
        en: [
          {
            speaker: 'patient',
            text: "This is Ramesh. I can't make tomorrow's appointment with Dr. Prem. Can I move it to Friday?",
          },
          {
            speaker: 'agent',
            text: "Of course. Dr. Prem's Friday schedule has 11:00 AM open. Shall I send a request to move tomorrow's appointment to Friday at 11:00 AM?",
          },
          {
            speaker: 'patient',
            text: 'Yes, Friday 11:00 works.',
          },
          {
            speaker: 'agent',
            text: "I've sent the reschedule request for Friday at 11:00 AM to the clinic. You'll get a WhatsApp confirmation as soon as the front desk approves it.",
          },
        ],
        ta: [
          {
            speaker: 'patient',
            text: 'நான் ரமேஷ் பேசுறேன். நாளை டாக்டர் பிரேமிடம் இருக்கிற அப்பாயின்ட்மென்டை வெள்ளிக்கிழமைக்கு மாத்திக்கலாமா?',
          },
          {
            speaker: 'agent',
            text: 'கண்டிப்பா. டாக்டர் பிரேமின் வெள்ளிக்கிழமை ஷெட்யூல்ல காலை 11:00 மணி காலியா இருக்கு. நாளைக்கு பதிலா வெள்ளிக்கிழமை காலை 11:00 மணிக்கு மாற்றம் கேட்கலாமா?',
          },
          {
            speaker: 'patient',
            text: 'ஆமா, வெள்ளிக்கிழமை 11:00 மணி சரி.',
          },
          {
            speaker: 'agent',
            text: 'வெள்ளிக்கிழமை காலை 11:00 மணிக்கு மாற்றம் செய்ய கிளினிக்குக்கு அனுப்பிட்டேன். ஃபிரண்ட் டெஸ்க் உறுதி செய்ததும் WhatsApp-ல தகவல் வரும்.',
          },
        ],
        hi: [
          {
            speaker: 'patient',
            text: 'मैं रमेश बोल रहा हूँ। कल डॉ. प्रेम के साथ जो अपॉइंटमेंट है, उसे शुक्रवार पर शिफ़्ट कर सकते हैं?',
          },
          {
            speaker: 'agent',
            text: 'जी ज़रूर। डॉ. प्रेम के शुक्रवार के शेड्यूल में सुबह 11:00 बजे खाली है। कल की जगह शुक्रवार सुबह 11:00 बजे का अनुरोध भेज दूँ?',
          },
          {
            speaker: 'patient',
            text: 'हाँ, शुक्रवार 11:00 बजे ठीक है।',
          },
          {
            speaker: 'agent',
            text: 'शुक्रवार सुबह 11:00 बजे के लिए री-शेड्यूल का अनुरोध क्लिनिक को भेज दिया है। फ़्रंट डेस्क मंज़ूरी देते ही WhatsApp पर पुष्टि मिल जाएगी।',
          },
        ],
      },
    },
    {
      id: 'question',
      chip: 'Fees & hours',
      eyebrow: 'Clinic question · Answered from your details',
      outcomeTitle: 'Question answered',
      outcomeBadge: 'Resolved',
      tone: 'resolved',
      rows: [
        ['Caller', 'Suresh'],
        ['Topic', 'Fees · Doctor schedule'],
        ['Source', 'Clinic settings'],
        ['Staff time', 'None needed'],
      ],
      note: "Answers come only from the clinic's own details and knowledge base.",
      followUp: 'No staff interruption — and no invented fee or timing.',
      scripts: {
        en: [
          {
            speaker: 'patient',
            text: "What is Dr. Prem's consultation fee, and is he available on Saturday?",
          },
          {
            speaker: 'agent',
            text: "Dr. Prem's consultation fee is ₹600, and his Saturday OPD runs from 10:00 AM to 1:00 PM. Would you like me to book a slot?",
          },
          {
            speaker: 'patient',
            text: 'Not right now, thank you.',
          },
          {
            speaker: 'agent',
            text: "You're welcome. Call back anytime — Vaidhyaa answers day and night.",
          },
        ],
        ta: [
          {
            speaker: 'patient',
            text: 'டாக்டர் பிரேம் கன்சல்டேஷன் கட்டணம் எவ்வளவு? சனிக்கிழமை அவர் இருக்கிறாரா?',
          },
          {
            speaker: 'agent',
            text: 'டாக்டர் பிரேமின் கன்சல்டேஷன் கட்டணம் ₹600. சனிக்கிழமை காலை 10:00 முதல் மதியம் 1:00 வரை அவர் ஓபிடியில் இருப்பார். ஒரு அப்பாயின்ட்மென்ட் பதிவு செய்யவா?',
          },
          {
            speaker: 'patient',
            text: 'இப்போ வேணாம், நன்றி.',
          },
          {
            speaker: 'agent',
            text: 'சரி. எப்போ வேணும்னாலும் கூப்பிடுங்க — வைத்தியா இரவு பகல் எப்போதும் பதில் சொல்லும்.',
          },
        ],
        hi: [
          {
            speaker: 'patient',
            text: 'डॉ. प्रेम की कंसल्टेशन फ़ीस कितनी है? और शनिवार को वे आते हैं?',
          },
          {
            speaker: 'agent',
            text: 'डॉ. प्रेम की कंसल्टेशन फ़ीस ₹600 है, और शनिवार को उनका OPD सुबह 10:00 से दोपहर 1:00 बजे तक रहता है। क्या अपॉइंटमेंट बुक कर दूँ?',
          },
          {
            speaker: 'patient',
            text: 'अभी नहीं, धन्यवाद।',
          },
          {
            speaker: 'agent',
            text: 'ठीक है। जब भी ज़रूरत हो कॉल कीजिए — वैद्या दिन-रात उपलब्ध है।',
          },
        ],
      },
    },
    {
      id: 'emergency',
      chip: 'Emergency call',
      eyebrow: 'Safety first · After hours',
      outcomeTitle: 'Emergency alert raised',
      outcomeBadge: 'Urgent',
      tone: 'urgent',
      rows: [
        ['Caller', 'Ravi'],
        ['Concern', 'Severe chest pain · 11 PM'],
        ['Guidance', 'Emergency care, immediately'],
        ['Staff alert', 'Emergency alert recorded'],
      ],
      note: 'Routine booking is skipped. Emergency help is never delayed.',
      followUp: 'Logged as an emergency outcome and sent to staff as an alert.',
      scripts: {
        en: [
          {
            speaker: 'patient',
            text: "It's 11 PM and my father has severe chest pain and is sweating. Can I get an appointment now?",
          },
          {
            speaker: 'agent',
            text: "Please don't wait for an appointment — take him to the nearest emergency department right away, or call your local emergency number now. I'm recording this as an emergency alert for the clinic with your details.",
          },
          {
            speaker: 'patient',
            text: "Okay, we're going to the hospital now.",
          },
          {
            speaker: 'agent',
            text: 'Please go now. Take his ID and current medicines if you can. The clinic team has been alerted.',
          },
        ],
        ta: [
          {
            speaker: 'patient',
            text: 'இப்போ இரவு 11 மணி. அப்பாவுக்கு நெஞ்சில் கடுமையான வலி, வியர்க்கிறார். இப்போ அப்பாயின்ட்மென்ட் கிடைக்குமா?',
          },
          {
            speaker: 'agent',
            text: 'அப்பாயின்ட்மென்டுக்காக காத்திருக்காதீங்க — உடனே அருகில் உள்ள அவசர சிகிச்சை பிரிவுக்கு அழைத்துச் செல்லுங்கள், அல்லது உங்கள் பகுதி அவசர எண்ணை இப்போதே அழையுங்கள். உங்கள் விவரங்களை கிளினிக்குக்கு அவசர எச்சரிக்கையாக பதிவு செய்துவிட்டேன்.',
          },
          {
            speaker: 'patient',
            text: 'சரி, இப்போவே ஆஸ்பத்திரைக்கு கூட்டிட்டு போறோம்.',
          },
          {
            speaker: 'agent',
            text: 'உடனே செல்லுங்கள். முடிந்தால் அவரது அடையாள அட்டையும் தற்போதைய மருந்துகளும் எடுத்துக்கொள்ளுங்கள். கிளினிக் குழுவுக்கு தகவல் சொல்லிட்டேன்.',
          },
        ],
        hi: [
          {
            speaker: 'patient',
            text: 'रात के 11 बज रहे हैं। पापा को सीने में तेज़ दर्द है और पसीना आ रहा है। क्या अभी अपॉइंटमेंट मिल सकता है?',
          },
          {
            speaker: 'agent',
            text: 'अपॉइंटमेंट का इंतज़ार मत कीजिए — उन्हें तुरंत नज़दीकी इमरजेंसी विभाग ले जाइए, या अपने इलाके का इमरजेंसी नंबर अभी डायल कीजिए। मैंने आपकी जानकारी क्लिनिक के इमरजेंसी अलर्ट में दर्ज कर दी है।',
          },
          {
            speaker: 'patient',
            text: 'ठीक है, हम अभी अस्पताल जा रहे हैं।',
          },
          {
            speaker: 'agent',
            text: 'बिना देर किए जाइए। हो सके तो उनका आईडी कार्ड और चल रही दवाइयाँ साथ रखिए। क्लिनिक टीम को सूचना दे दी गई है।',
          },
        ],
      },
    },
  ],
  languages: [
    {
      id: 'en',
      label: 'English',
      name: 'English',
    },
    {
      id: 'ta',
      label: 'தமிழ்',
      name: 'Tamil',
    },
    {
      id: 'hi',
      label: 'हिन्दी',
      name: 'Hindi',
    },
  ],
  speakers: {
    en: {
      patient: 'Patient',
      agent: 'Vaidhyaa',
    },
    ta: {
      patient: 'நோயாளி',
      agent: 'வைத்தியா',
    },
    hi: {
      patient: 'मरीज़',
      agent: 'वैद्या',
    },
  },
  languageNames: {
    en: 'English',
    ta: 'Tamil',
    hi: 'Hindi',
  },
} as const;
