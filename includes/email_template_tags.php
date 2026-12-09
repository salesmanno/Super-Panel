<?php

function evaluateEmailTemplateCondition(string $expression, array $variables): bool
{
    $expression = trim($expression);
    if (preg_match('/^\(\s*(eq|ne)\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+("([^"]*)"|\'([^\']*)\')\s*\)$/', $expression, $m)) {
        $actual = (string) ($variables[$m[2]] ?? '');
        $expected = $m[4] !== '' || str_starts_with($m[3], '"') ? ($m[4] ?? '') : ($m[5] ?? '');
        $equal = $actual === $expected;
        return $m[1] === 'eq' ? $equal : !$equal;
    }
    if (preg_match('/^[a-zA-Z_][a-zA-Z0-9_]*$/', $expression)) {
        $val = $variables[$expression] ?? null;
        if (is_string($val)) return trim($val) !== '' && trim($val) !== '0';
        return !empty($val);
    }
    throw new InvalidArgumentException('E-postmalen inneholder en ugyldig betingelse: ' . $expression);
}

function validateEmailTemplateConditionalBlocks(string $template, array $variables): void
{
    $pattern = '/\{\{#if\s+(.+?)\}\}|\{\{else\s+if\s+(.+?)\}\}|\{\{else\}\}|\{\{\/if\}\}/';
    preg_match_all($pattern, $template, $tokens, PREG_SET_ORDER);
    $stack = [];
    foreach ($tokens as $token) {
        $full = $token[0];
        if (str_starts_with($full, '{{#if')) {
            evaluateEmailTemplateCondition($token[1], $variables);
            $stack[] = false;
        } elseif (preg_match('/^\{\{else\s+if\s+/', $full)) {
            if ($stack === [] || $stack[array_key_last($stack)] === true) {
                throw new InvalidArgumentException('E-postmalen inneholder en ugyldig else if-blokk.');
            }
            evaluateEmailTemplateCondition($token[2], $variables);
        } elseif ($full === '{{else}}') {
            if ($stack === [] || $stack[array_key_last($stack)] === true) {
                throw new InvalidArgumentException('E-postmalen inneholder en ugyldig else-blokk.');
            }
            $stack[array_key_last($stack)] = true;
        } else {
            if ($stack === []) {
                throw new InvalidArgumentException('E-postmalen inneholder en ugyldig avslutning ({{/if}}).');
            }
            array_pop($stack);
        }
    }
    $stripped = preg_replace($pattern, '', $template) ?? $template;
    if ($stack !== [] || preg_match('/\{\{#if\b|\{\{else\b|\{\{\/if\}\}/', $stripped)) {
        throw new InvalidArgumentException('E-postmalen inneholder uavsluttede eller ugyldige betingede blokker.');
    }
}

function renderEmailTemplateConditionalBlocks(string $template, array $variables): string
{
    if (!preg_match('/\{\{#if\b|\{\{else\b|\{\{\/if\}\}/', $template)) {
        return $template;
    }
    validateEmailTemplateConditionalBlocks($template, $variables);
    $tokenPattern = '/\{\{#if\s+(.+?)\}\}|\{\{else\s+if\s+(.+?)\}\}|\{\{else\}\}|\{\{\/if\}\}/';
    while (preg_match('/\{\{#if\s+(.+?)\}\}/', $template, $opening, PREG_OFFSET_CAPTURE)) {
        $blockStart = $opening[0][1];
        $contentStart = $blockStart + strlen($opening[0][0]);
        $scanOffset = $contentStart;
        $depth = 1;
        $branches = [['cond' => $opening[1][0], 'start' => $contentStart, 'end' => null]];
        $blockEnd = null;

        while (preg_match($tokenPattern, $template, $token, PREG_OFFSET_CAPTURE, $scanOffset)) {
            $tokenText = $token[0][0];
            $tokenStart = $token[0][1];
            $tokenEnd = $tokenStart + strlen($tokenText);
            if (str_starts_with($tokenText, '{{#if')) {
                $depth++;
            } elseif ($tokenText === '{{/if}}') {
                $depth--;
                if ($depth === 0) {
                    $branches[array_key_last($branches)]['end'] = $tokenStart;
                    $blockEnd = $tokenEnd;
                    break;
                }
            } elseif ($depth === 1 && preg_match('/^\{\{else\s+if\s+/', $tokenText)) {
                $branches[array_key_last($branches)]['end'] = $tokenStart;
                $branches[] = ['cond' => $token[2][0], 'start' => $tokenEnd, 'end' => null];
            } elseif ($depth === 1 && $tokenText === '{{else}}') {
                $branches[array_key_last($branches)]['end'] = $tokenStart;
                $branches[] = ['cond' => null, 'start' => $tokenEnd, 'end' => null];
            }
            $scanOffset = $tokenEnd;
        }

        if ($blockEnd === null) {
            throw new InvalidArgumentException('E-postmalen inneholder en uavsluttet betinget blokk.');
        }

        $selected = '';
        foreach ($branches as $branch) {
            if ($branch['cond'] === null || evaluateEmailTemplateCondition($branch['cond'], $variables)) {
                $selected = substr($template, $branch['start'], $branch['end'] - $branch['start']);
                break;
            }
        }
        $selected = renderEmailTemplateConditionalBlocks($selected, $variables);
        $template = substr_replace($template, $selected, $blockStart, $blockEnd - $blockStart);
    }
    return $template;
}

function replaceKnownEmailTemplateTags(string $template, array $variables): string
{
    $rendered = renderEmailTemplateConditionalBlocks($template, $variables);
    $placeholders = [];
    foreach ($variables as $key => $value) {
        $placeholders['{{' . $key . '}}'] = (string) $value;
    }

    return replaceKnownEmailTemplatePlaceholders($rendered, $placeholders);
}

function replaceKnownEmailTemplatePlaceholders(
    string $template,
    array $placeholders
): string {
    return preg_replace_callback(
        '/\{\{[a-zA-Z_][a-zA-Z0-9_]*\}\}/',
        static fn(array $match): string => array_key_exists($match[0], $placeholders)
            ? (string) $placeholders[$match[0]]
            : $match[0],
        $template
    ) ?? $template;
}