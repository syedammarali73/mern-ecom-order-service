import request from 'supertest';
import app from '../src/app.js'

describe('GET /health', () => {
    it('returns 200 and status ok', async () => {
        const res = await request(app).get('/health');
        console.log(res);

        expect(res.status).toBe(200);
    })
})