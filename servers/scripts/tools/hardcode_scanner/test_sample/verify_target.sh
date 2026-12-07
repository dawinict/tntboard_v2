#!/bin/bash
# 하드코딩 탐지 테스트용 스크립트
export SERVER_IP="192.168.10.99"
export DB_PORT=":3306"
export DB_URL="jdbc:oracle:thin:@10.0.0.15:1521:ORCL"
export DB_PASS="super_secret_pwd_123!"
export LOG_PATH="/usr/local/tomcat/logs"
echo "Starting service on http://192.168.10.99:3306"
