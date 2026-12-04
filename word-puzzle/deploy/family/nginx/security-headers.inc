# location 自己设置 Cache-Control 时不会继承父级 add_header，必须同时包含此文件。
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options $wp_frame_policy always;
add_header Referrer-Policy "same-origin" always;
add_header Strict-Transport-Security $wp_security_hsts always;
# 先通过浏览器控制台检查内联脚本、样式和录音兼容性，不收集含用户地址的外部报告。
add_header Content-Security-Policy-Report-Only "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; media-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'" always;
