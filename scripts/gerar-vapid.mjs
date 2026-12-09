// Gera as chaves do push. Rode uma vez: npm run vapid
import webpush from "web-push";
const k = webpush.generateVAPIDKeys();
console.log("\nCole estas variáveis no Netlify (Site configuration → Environment variables):\n");
console.log("VAPID_PUBLIC=" + k.publicKey);
console.log("VAPID_PRIVATE=" + k.privateKey + "\n");
