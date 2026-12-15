const db = require("./db");

async function testConnection() {
    try {
        const connection = await db.getConnection();

        console.log("SUCCESS: APSCE STU_PLACIFY. connected to MySQL!");

        connection.release();
        await db.end();

    } catch (error) {
        console.log("Database connection failed:");
        console.log(error.message);
    }
}

testConnection();