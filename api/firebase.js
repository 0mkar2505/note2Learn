export const firebaseConfig = {
  apiKey: 'AIzaSyCfGHdD2AVcJp8KIHbWHlQpAK77kB38mBY',
  authDomain: 'note2learn-1827c.firebaseapp.com',
  projectId: 'note2learn-1827c',
  storageBucket: 'note2learn-1827c.firebasestorage.app',
  messagingSenderId: '126679467202',
  appId: '1:126679467202:web:3329b832655a095e32275b'
};

let services;
export function getServices() {
  if (!services) {
    services = Promise.all([
      import('https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js'),
      import('https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js')
    ])
      .then(([appSDK, authSDK, storeSDK]) => {
        const app = appSDK.initializeApp(firebaseConfig);
        return {
          auth: authSDK.getAuth(app),
          db: storeSDK.getFirestore(app),
          authSDK,
          storeSDK
        };
      })
      .catch(error => {
        services = undefined;
        throw error;
      });
  }
  return services;
}
