MYMAIL FULL PROJECT
===================

WHAT THIS PROJECT DOES
- Modern animated webmail interface
- Secure Gmail connection through Google OAuth 2.0
- Yahoo, iCloud, Outlook, Rambler, and custom servers through IMAP/SMTP
- Loads inbox messages
- Opens message text
- Sends messages
- Includes Render deployment configuration

IMPORTANT LIMITS
1. A website cannot create a real @mymail.com mailbox by itself.
2. You must own the domain and connect it to a mail-hosting service.
3. Yahoo, iCloud, Outlook, Rambler, and many other providers require an
   app-specific password. Do not enter your normal account password.
4. This starter stores an IMAP app password in the server session so it can
   sync mail. The default in-memory session store is for personal testing only.
   Before opening this to other users, use a database-backed encrypted account
   store and a production session store.
5. Some Microsoft accounts disable basic IMAP/SMTP password authentication.
   Those accounts need Microsoft OAuth, which is not included in this starter.

LOCAL SETUP
1. Install Node.js 20 or newer.
2. Extract the ZIP.
3. Open a terminal in the project folder.
4. Run:
      npm install
5. Rename .env.example to .env.
6. Set SESSION_SECRET to a long random value.
7. Run:
      npm start
8. Open:
      http://localhost:3000

GMAIL SETUP
1. Open Google Cloud Console.
2. Create a project.
3. Enable the Gmail API.
4. Configure the OAuth consent screen.
5. Create an OAuth 2.0 Client ID of type "Web application".
6. Add this authorized redirect URI for local testing:
      http://localhost:3000/auth/google/callback
7. Copy the Client ID and Client Secret into .env.
8. Keep your test account listed as an OAuth test user while the app is in
   testing mode.

RENDER SETUP
1. Upload this project to GitHub.
2. Create a Render Web Service from the repository, or use render.yaml.
3. Add environment variables:
      BASE_URL=https://YOUR-SERVICE.onrender.com
      GOOGLE_CLIENT_ID=...
      GOOGLE_CLIENT_SECRET=...
      GOOGLE_REDIRECT_URI=https://YOUR-SERVICE.onrender.com/auth/google/callback
      SESSION_SECRET=...
4. Add the same Render callback URL to the Google OAuth client's authorized
   redirect URIs.
5. Build command:
      npm install
6. Start command:
      npm start
7. Do not set a publish/build directory. This is a Node web service.

CUSTOM @MYMAIL.COM ADDRESSES
To make real addresses such as name@mymail.com:
- Own the domain.
- Buy or configure mail hosting.
- Add MX, SPF, DKIM, and DMARC DNS records.
- Use the Custom IMAP / SMTP option in this app with the server information
  from your mail host.
- Change CUSTOM_DOMAIN in .env to your actual domain.

SECURITY BEFORE PUBLIC USE
- Use HTTPS.
- Replace express-session's MemoryStore with Redis or another persistent store.
- Encrypt provider tokens and app passwords at rest.
- Add CSRF protection, rate limits, account isolation, input validation, and
  audit logging.
- Have a privacy policy and follow each provider's OAuth requirements.
