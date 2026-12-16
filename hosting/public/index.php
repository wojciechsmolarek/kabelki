<?php
declare(strict_types=1);

// Kabelki — prywatny magazyn zdjęć na hostingu współdzielonym PHP.
// Obiekty adresowane sumą sha256; dostęp wyłącznie po tokenie Bearer.
// Brak listowania, kasowania i jakichkolwiek komunikatów diagnostycznych.

error_reporting(0);
ini_set('display_errors', '0');
ini_set('log_errors', '1');

const MAX_BYTES = 25 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function finish(int $code): never
{
    http_response_code($code);
    exit;
}

header('X-Content-Type-Options: nosniff');
header('Cache-Control: private, no-store');

// Konfiguracja poza docrootem; brak lub błąd = odmowa (fail closed).
$configFile = dirname(__DIR__) . '/config.php';
if (!is_file($configFile)) {
    finish(503);
}
$config = require $configFile;
if (
    !is_array($config)
    || !isset($config['token'], $config['directory'])
    || !is_string($config['token'])
    || strlen($config['token']) < 32
    || !is_string($config['directory'])
) {
    finish(503);
}
$token = $config['token'];
$dir = realpath($config['directory']);
$docroot = realpath((string)($_SERVER['DOCUMENT_ROOT'] ?? ''));
if ($dir === false || !is_dir($dir) || $docroot === false) {
    finish(503);
}
// Katalog danych nie może leżeć w docroot ani być jego rodzicem.
if (
    $dir === $docroot
    || str_starts_with($dir . DIRECTORY_SEPARATOR, $docroot . DIRECTORY_SEPARATOR)
    || str_starts_with($docroot . DIRECTORY_SEPARATOR, $dir . DIRECTORY_SEPARATOR)
) {
    finish(503);
}

// Uwierzytelnianie — Bearer, porównanie odporne na timing.
$auth = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
if ($auth === '' && function_exists('apache_request_headers')) {
    $headers = apache_request_headers();
    $auth = $headers['Authorization'] ?? $headers['authorization'] ?? '';
}
$given = '';
if (is_string($auth) && preg_match('/^Bearer\s+(\S+)$/i', $auth, $m)) {
    $given = $m[1];
}
if ($given === '' || !hash_equals($token, $given)) {
    finish(401);
}

$method = $_SERVER['REQUEST_METHOD'] ?? '';

function fileMime(string $path): ?string
{
    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $type = $finfo->file($path);
    if (!is_string($type) || !in_array($type, TYPES, true)) {
        return null;
    }
    // Dodatkowa walidacja struktury obrazu.
    if (@getimagesize($path) === false) {
        return null;
    }
    return $type;
}

if ($method === 'GET') {
    $hash = $_GET['sha256'] ?? '';
    if (!is_string($hash) || !preg_match('/^[0-9a-f]{64}$/', $hash)) {
        finish(400);
    }
    $path = $dir . DIRECTORY_SEPARATOR . $hash;
    if (!is_file($path)) {
        finish(404);
    }
    $size = filesize($path);
    if ($size === false || $size === 0 || $size > MAX_BYTES) {
        finish(404);
    }
    $type = fileMime($path);
    if ($type === null) {
        finish(404);
    }
    header('Content-Type: ' . $type);
    header('Content-Length: ' . $size);
    $in = fopen($path, 'rb');
    if ($in === false) {
        finish(404);
    }
    fpassthru($in);
    fclose($in);
    exit;
}

if ($method === 'POST') {
    $tmp = $dir . DIRECTORY_SEPARATOR . '.upload-' . bin2hex(random_bytes(8));
    $out = fopen($tmp, 'xb');
    if ($out === false) {
        finish(503);
    }
    $in = fopen('php://input', 'rb');
    if ($in === false) {
        fclose($out);
        @unlink($tmp);
        finish(400);
    }
    $ctx = hash_init('sha256');
    $written = 0;
    $ioError = false;
    $tooBig = false;
    while (!feof($in)) {
        $chunk = fread($in, 8192);
        if ($chunk === false) {
            $ioError = true;
            break;
        }
        $written += strlen($chunk);
        if ($written > MAX_BYTES) {
            $tooBig = true;
            break;
        }
        hash_update($ctx, $chunk);
        if (fwrite($out, $chunk) !== strlen($chunk)) {
            $ioError = true;
            break;
        }
    }
    fclose($in);
    if (!fflush($out)) {
        $ioError = true;
    }
    fclose($out);
    if ($ioError) {
        @unlink($tmp);
        finish(503);
    }
    if ($tooBig || $written === 0) {
        @unlink($tmp);
        finish(400);
    }
    $hash = hash_final($ctx);
    // Verify what actually landed on disk before publishing.
    if (@hash_file('sha256', $tmp) !== $hash) {
        @unlink($tmp);
        finish(503);
    }
    if (fileMime($tmp) === null) {
        @unlink($tmp);
        finish(415);
    }
    $target = $dir . DIRECTORY_SEPARATOR . $hash;
    // Idempotencja: obiekt o tej samej sumie już istnieje.
    if (!is_file($target)) {
        if (!rename($tmp, $target)) {
            @unlink($tmp);
            finish(503);
        }
    } else {
        @unlink($tmp);
    }
    header('Content-Type: application/json');
    echo json_encode(['sha256' => $hash]);
    exit;
}

finish(405);
