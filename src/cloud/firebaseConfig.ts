/**
 * Which Firebase project the cloud features talk to. These values are public
 * by design (they only name the project); what protects the data is sign-in
 * plus the security rules in firestore.rules. See docs/FIREBASE_SETUP.md.
 */
export const firebaseConfig = {
  apiKey: 'AIzaSyBXKRnMry3iVeGmBePq00kehiSn_VKhQCk',
  authDomain: 'just-task-it-87482.firebaseapp.com',
  projectId: 'just-task-it-87482',
  storageBucket: 'just-task-it-87482.firebasestorage.app',
  messagingSenderId: '599117936676',
  appId: '1:599117936676:web:c721a129117dd220eac0b1',
};

/** Where the web version lives (Firebase Hosting, docs/HOSTING.md); named in invitation emails. */
export const WEB_URL = `https://${firebaseConfig.projectId}.web.app`;
