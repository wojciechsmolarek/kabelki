<?php
// Skopiuj do hosting/config.php (poza docroot!) i uzupełnij wartości.
return [
    // Min. 32 znaki, ten sam sekret co PHOTO_API_TOKEN w .env.local aplikacji.
    'token' => '',
    // Istniejący katalog POZA document root, np. dirname(__DIR__) . '/data'
    // (albo ścieżka absolutna poza public_html). Musi istnieć i być zapisywalny.
    'directory' => dirname(__DIR__) . '/data',
];
