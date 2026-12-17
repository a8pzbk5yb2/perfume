<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(403); exit("CLI only\n"); }

echo "Automatic daily accrual is disabled; users claim daily plan income manually in My Investments.\n";
