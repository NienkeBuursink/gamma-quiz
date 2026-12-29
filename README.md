# GAMMA Pubquiz

## Quiz openen

- **Teams:** https://nienkebuursink.github.io/gamma-quiz/
- **Quizmaster:** https://nienkebuursink.github.io/gamma-quiz/?rol=host
- **Groot scherm:** https://nienkebuursink.github.io/gamma-quiz/?rol=scherm

Deelnemers gebruiken de basis-URL of scannen de QR-code op het grote scherm. De quizmaster en het grote scherm loggen in met het quizmasteraccount.

## Firebase

Het Firebase-project is **gamma-quiz-8ea2a**:

- [Firebase Console: projectoverzicht](https://console.firebase.google.com/project/gamma-quiz-8ea2a/overview)
- De database staat onder **Build → Realtime Database** in de Firebase Console.
- De database-URL is `https://gamma-quiz-8ea2a-default-rtdb.europe-west1.firebasedatabase.app`.
- Quizmasteraccounts staan onder **Build → Authentication → Users**.

## Vragen aanpassen en publiceren

De vaste quizvragen staan in [`vragen.json`](./vragen.json). Wijzigingen worden live opgeslagen na een commit.
Buzzer-muziek kan een mp3- of mp4-bestand zijn. Zet het bestand bijvoorbeeld in `media/` en vul bij de vraag `"link": "media/nummer.mp3"` in; een pad naar `media/nummer.mp4` werkt ook.
