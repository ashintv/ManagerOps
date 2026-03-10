/**
 * Shared Logger Utility
 * Provides consistent logging across all services
 */

export enum LogLevel {
    DEBUG = 'DEBUG',
    INFO = 'INFO',
    WARN = 'WARN',
    ERROR = 'ERROR'
}

export class Logger {
    private serviceName: string;
    private enableColors: boolean;

    constructor(serviceName: string, enableColors: boolean = true) {
        this.serviceName = serviceName;
        this.enableColors = enableColors;
    }

    private getTimestamp(): string {
        return new Date().toISOString();
    }

    private colorize(text: string, colorCode: number): string {
        if (!this.enableColors) return text;
        return `\x1b[${colorCode}m${text}\x1b[0m`;
    }

    private formatMessage(level: LogLevel, message: string, meta?: any): string {
        const timestamp = this.getTimestamp();
        const service = this.colorize(`[${this.serviceName}]`, 36); // Cyan
        
        let levelStr: string;
        switch (level) {
            case LogLevel.DEBUG:
                levelStr = this.colorize('[DEBUG]', 90); // Gray
                break;
            case LogLevel.INFO:
                levelStr = this.colorize('[INFO]', 32); // Green
                break;
            case LogLevel.WARN:
                levelStr = this.colorize('[WARN]', 33); // Yellow
                break;
            case LogLevel.ERROR:
                levelStr = this.colorize('[ERROR]', 31); // Red
                break;
        }

        let output = `${timestamp} ${service} ${levelStr} ${message}`;
        
        if (meta !== undefined) {
            output += '\n' + JSON.stringify(meta, null, 2);
        }

        return output;
    }

    debug(message: string, meta?: any): void {
        console.log(this.formatMessage(LogLevel.DEBUG, message, meta));
    }

    info(message: string, meta?: any): void {
        console.log(this.formatMessage(LogLevel.INFO, message, meta));
    }

    warn(message: string, meta?: any): void {
        console.warn(this.formatMessage(LogLevel.WARN, message, meta));
    }

    error(message: string, error?: any): void {
        let meta: any;
        if (error instanceof Error) {
            meta = {
                errorMessage: error.message,
                errorName: error.name,
                stack: error.stack
            };
        } else {
            meta = error;
        }
        console.error(this.formatMessage(LogLevel.ERROR, message, meta));
    }

    separator(char: string = '=', length: number = 60): void {
        console.log(char.repeat(length));
    }
}

// Export factory function for creating loggers
export function createLogger(serviceName: string): Logger {
    return new Logger(serviceName);
}

// Made with Bob
