<?php
// Copy to config.php on the CUSTOMER project, not the admin portal.
return [
    'portal_origin' => 'https://super.salesman.no',
    // Enable ONLY after bootstrap, tracking guards, write guards and card markers
    // described in ../EXPWEBPREVIEW.md are installed throughout the customer app.
    'integration_ready' => false,
    // Optional absolute path to existing session setup (must produce no output).
    'session_bootstrap' => null,
];
